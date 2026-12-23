import * as cdk from 'aws-cdk-lib'
import * as certificatemanager from 'aws-cdk-lib/aws-certificatemanager'
import * as cloudfront from 'aws-cdk-lib/aws-cloudfront'
import * as origins from 'aws-cdk-lib/aws-cloudfront-origins'
import * as route53 from 'aws-cdk-lib/aws-route53'
import * as s3 from 'aws-cdk-lib/aws-s3'
import * as s3n from 'aws-cdk-lib/aws-s3-notifications'
import * as sqs from 'aws-cdk-lib/aws-sqs'
import { NagSuppressions } from 'cdk-nag'
import { Construct } from 'constructs'

export interface LimulusDotNetStackProps extends cdk.StackProps {
  branchName: string
}

/**
 * The hostname of a branch's preview. The prefix keeps a branch from claiming the name of a
 * real service, such as `id` or `mastodon`.
 */
export function previewDomainName(branchName: string): string {
  const label = `preview-${branchName}`
  if (!/^[a-z0-9-]*[a-z0-9]$/.test(label) || label.length > 63) {
    throw new Error(
      `Branch name "${branchName}" cannot be a preview hostname: use only lowercase letters, digits and hyphens`
    )
  }
  return `${label}.limulus.net`
}

/**
 * Keeps a bucket and its objects when the stack is deleted. The bucket was created with
 * `autoDeleteObjects`, whose custom resource empties the bucket when it is deleted, so that
 * is retained too: neither deleting the stack nor taking `autoDeleteObjects` away in a later
 * deploy then runs it.
 */
function retainBucket(bucket: s3.Bucket): void {
  const autoDelete = bucket.node.findChild('AutoDeleteObjectsCustomResource')
  // Overrides, because CDK refuses to combine `autoDeleteObjects` with another policy
  for (const construct of [bucket, autoDelete]) {
    const resource = construct.node.defaultChild as cdk.CfnResource
    resource.addOverride('DeletionPolicy', 'Retain')
    resource.addOverride('UpdateReplacePolicy', 'Retain')
  }
}

export class LimulusDotNetStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: LimulusDotNetStackProps) {
    super(scope, id, props)

    const { branchName } = props
    const isMainBranch = branchName === 'main'
    const domainNames = isMainBranch
      ? ['limulus.net', 'www.limulus.net']
      : [previewDomainName(branchName)]

    // Parameters rather than values in the template, because CD uploads the template as an
    // artifact, which anyone can download from a public repo
    const zoneId = new cdk.CfnParameter(this, 'HostedZoneId', {
      description: 'The Route 53 hosted zone ID for limulus.net',
    }).valueAsString
    const certificateArn = new cdk.CfnParameter(this, 'CertificateArn', {
      description: 'The ARN of the us-east-1 certificate for limulus.net, www and *',
    }).valueAsString

    // S3 Bucket for static site content
    const staticSiteBucket = new s3.Bucket(this, 'StaticSiteBucket', {
      bucketName: undefined, // Let CDK generate the name
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      enforceSSL: true,
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_ENFORCED,
      versioned: isMainBranch,
      lifecycleRules: isMainBranch
        ? [
            {
              id: 'ExpireOldVersions',
              noncurrentVersionExpiration: cdk.Duration.days(30),
            },
          ]
        : undefined,
    })

    NagSuppressions.addResourceSuppressions(staticSiteBucket, [
      {
        id: 'AwsSolutions-S1',
        reason: 'Access logging not required for static website content bucket',
      },
    ])

    // S3 Bucket for CloudFront distribution logs
    const cloudFrontLogsBucket = new s3.Bucket(this, 'CloudFrontDistributionLogsBucket', {
      bucketName: undefined, // Let CDK generate the name
      encryption: s3.BucketEncryption.S3_MANAGED,
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
      enforceSSL: true,
      lifecycleRules: [
        {
          id: 'MoveToInfrequentAccess',
          enabled: true,
          transitions: [
            {
              storageClass: s3.StorageClass.INFREQUENT_ACCESS,
              transitionAfter: cdk.Duration.days(30),
            },
          ],
        },
        {
          // The logs hold visitors' IP addresses
          id: 'ExpireLogs',
          enabled: true,
          expiration: cdk.Duration.days(90),
        },
      ],
      objectOwnership: s3.ObjectOwnership.BUCKET_OWNER_PREFERRED,
    })

    NagSuppressions.addResourceSuppressions(cloudFrontLogsBucket, [
      {
        id: 'AwsSolutions-S1',
        reason: 'Overkill for static site',
      },
    ])

    if (isMainBranch) {
      retainBucket(staticSiteBucket)
      retainBucket(cloudFrontLogsBucket)
    }

    // SQS Queues for log processing
    const logProcessingDeadLetterQueue = new sqs.Queue(
      this,
      'LogProcessingSqsDeadLetterQueue',
      {
        queueName: `limulus-dot-net-log-processing-dlq-${branchName}`,
        retentionPeriod: cdk.Duration.days(14),
        enforceSSL: true,
      }
    )

    const logProcessingQueue = new sqs.Queue(this, 'LogProcessingSqsQueue', {
      queueName: `limulus-dot-net-log-processing-${branchName}`,
      retentionPeriod: cdk.Duration.days(14),
      visibilityTimeout: cdk.Duration.minutes(5),
      enforceSSL: true,
      deadLetterQueue: {
        queue: logProcessingDeadLetterQueue,
        maxReceiveCount: 3,
      },
    })

    // S3 notification to SQS for log processing
    cloudFrontLogsBucket.addEventNotification(
      s3.EventType.OBJECT_CREATED,
      new s3n.SqsDestination(logProcessingQueue),
      { prefix: 'limulus-dot-net/' }
    )

    // Suppress CDK Nag warnings for the Lambda that CDK generates for S3->SQS notifications,
    // and for nothing else in the stack
    const notificationsHandler = this.node.children.find((child) =>
      child.node.id.startsWith('BucketNotificationsHandler')
    )
    if (!notificationsHandler) {
      throw new Error('CDK did not create the bucket notifications handler')
    }
    NagSuppressions.addResourceSuppressions(
      notificationsHandler,
      [
        {
          id: 'AwsSolutions-IAM4',
          reason:
            'AWS managed policy AWSLambdaBasicExecutionRole is appropriate for auto-generated S3 notification handler',
          appliesTo: [
            'Policy::arn:<AWS::Partition>:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole',
          ],
        },
        {
          id: 'AwsSolutions-IAM5',
          reason:
            'CDK grants the auto-generated S3 notification handler s3:PutBucketNotification on every bucket',
          appliesTo: ['Resource::*'],
        },
      ],
      true
    )

    // CloudFront Cache Policies
    const defaultCachePolicy = new cloudfront.CachePolicy(
      this,
      'CloudFrontDistributionDefaultCachePolicy',
      {
        cachePolicyName: `limulus-dot-net-cache-${branchName}`,
        comment: 'Default cache policy for limulus.net',
        defaultTtl: cdk.Duration.minutes(1),
        maxTtl: cdk.Duration.days(365),
        minTtl: cdk.Duration.seconds(0),
        enableAcceptEncodingGzip: true,
        enableAcceptEncodingBrotli: true,
        headerBehavior: cloudfront.CacheHeaderBehavior.none(),
        queryStringBehavior: cloudfront.CacheQueryStringBehavior.none(),
        cookieBehavior: cloudfront.CacheCookieBehavior.none(),
      }
    )

    const foreverCachePolicy = new cloudfront.CachePolicy(
      this,
      'CloudFrontDistributionForeverCachePolicy',
      {
        cachePolicyName: `limulus-dot-net-forever-cache-${branchName}`,
        comment: 'Cache policy for immutable assets',
        defaultTtl: cdk.Duration.days(365),
        maxTtl: cdk.Duration.days(365),
        minTtl: cdk.Duration.days(365),
        enableAcceptEncodingGzip: true,
        enableAcceptEncodingBrotli: true,
        headerBehavior: cloudfront.CacheHeaderBehavior.none(),
        queryStringBehavior: cloudfront.CacheQueryStringBehavior.none(),
        cookieBehavior: cloudfront.CacheCookieBehavior.none(),
      }
    )

    // CloudFront Response Headers Policies
    const securityHeadersBehavior: cloudfront.ResponseSecurityHeadersBehavior = {
      // Without includeSubdomains, which would bind every other limulus.net host too
      strictTransportSecurity: {
        accessControlMaxAge: cdk.Duration.days(365),
        override: true,
      },
      contentTypeOptions: { override: true },
      referrerPolicy: {
        referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN,
        override: true,
      },
      contentSecurityPolicy: {
        contentSecurityPolicy: "frame-ancestors 'none'",
        override: true,
      },
    }

    const responseHeadersPolicy = new cloudfront.ResponseHeadersPolicy(
      this,
      'CloudFrontResponseHeadersPolicy',
      {
        responseHeadersPolicyName: `limulus-dot-net-response-headers-${branchName}`,
        comment: 'Add headers to allow fine grained timers in JS runtime',
        securityHeadersBehavior,
        customHeadersBehavior: {
          customHeaders: [
            { header: 'Cross-Origin-Opener-Policy', value: 'same-origin', override: false },
            {
              header: 'Cross-Origin-Embedder-Policy',
              value: 'require-corp',
              override: false,
            },
          ],
        },
      }
    )

    const immutableResponseHeadersPolicy = new cloudfront.ResponseHeadersPolicy(
      this,
      'CloudFrontImmutableResponseHeadersPolicy',
      {
        responseHeadersPolicyName: `limulus-dot-net-immutable-response-headers-${branchName}`,
        comment: 'Add headers to cache resources forever',
        securityHeadersBehavior,
        customHeadersBehavior: {
          customHeaders: [
            {
              header: 'Cache-Control',
              value: 'public, max-age=31536000, immutable',
              override: true,
            },
            { header: 'Cross-Origin-Opener-Policy', value: 'same-origin', override: false },
            {
              header: 'Cross-Origin-Embedder-Policy',
              value: 'require-corp',
              override: false,
            },
          ],
        },
      }
    )

    // CloudFront Function for URL rewrites and redirects
    const requestFunction = new cloudfront.Function(this, 'CloudFrontRequestFunction', {
      functionName: `limulus-dot-net-rewrite-${branchName}`,
      comment: 'Default request handler - JavaScript with JSDoc types',
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromFile({
        filePath: './infra/functions/cloudfront-request.js',
      }),
    })

    // Origin Access Control for S3 (replaces deprecated OAI)
    const originAccessControl = new cloudfront.S3OriginAccessControl(
      this,
      'StaticSiteOAC',
      {
        description: 'Origin Access Control for static site bucket',
      }
    )

    // Mastodon's webfinger answer depends on the query string and the Accept header; the
    // visitor's cookies for limulus.net are none of its business
    const webfingerOriginRequestPolicy = new cloudfront.OriginRequestPolicy(
      this,
      'WebfingerOriginRequestPolicy',
      {
        originRequestPolicyName: `limulus-dot-net-webfinger-${branchName}`,
        comment: 'Forward only what webfinger needs',
        queryStringBehavior: cloudfront.OriginRequestQueryStringBehavior.all(),
        headerBehavior: cloudfront.OriginRequestHeaderBehavior.allowList(
          'Accept',
          'Origin'
        ),
        cookieBehavior: cloudfront.OriginRequestCookieBehavior.none(),
      }
    )

    // CloudFront Distribution
    const distribution = new cloudfront.Distribution(this, 'CloudFrontDistribution', {
      comment: `limulus-dot-net ${branchName}`,
      defaultRootObject: 'index.html',
      domainNames,
      certificate: certificatemanager.Certificate.fromCertificateArn(
        this,
        'Certificate',
        certificateArn
      ),
      httpVersion: cloudfront.HttpVersion.HTTP2_AND_3,
      priceClass: cloudfront.PriceClass.PRICE_CLASS_ALL,
      enableLogging: true,
      logBucket: cloudFrontLogsBucket,
      logFilePrefix: 'limulus-dot-net/',
      logIncludesCookies: false,
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(staticSiteBucket, {
          originAccessControl,
        }),
        cachePolicy: defaultCachePolicy,
        responseHeadersPolicy,
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        functionAssociations: [
          {
            function: requestFunction,
            eventType: cloudfront.FunctionEventType.VIEWER_REQUEST,
          },
        ],
        compress: true,
      },
      additionalBehaviors: {
        '/.well-known/webfinger': {
          origin: new origins.HttpOrigin('mastodon.limulus.net', {
            protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
            httpsPort: 443,
            httpPort: 80,
          }),
          cachePolicy: cloudfront.CachePolicy.CACHING_DISABLED,
          originRequestPolicy: webfingerOriginRequestPolicy,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          compress: true,
        },
        '/.well-known/host-meta': {
          origin: new origins.HttpOrigin('mastodon.limulus.net', {
            protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
            httpsPort: 443,
            httpPort: 80,
          }),
          cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.CORS_S3_ORIGIN,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          compress: true,
        },
        '/.well-known/nodeinfo': {
          origin: new origins.HttpOrigin('mastodon.limulus.net', {
            protocolPolicy: cloudfront.OriginProtocolPolicy.HTTPS_ONLY,
            httpsPort: 443,
            httpPort: 80,
          }),
          cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
          originRequestPolicy: cloudfront.OriginRequestPolicy.CORS_S3_ORIGIN,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          compress: true,
        },
        '/assets/immutable/*': {
          origin: origins.S3BucketOrigin.withOriginAccessControl(staticSiteBucket, {
            originAccessControl,
          }),
          cachePolicy: foreverCachePolicy,
          responseHeadersPolicy: immutableResponseHeadersPolicy,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          compress: true,
        },
        '/*.????????.*': {
          origin: origins.S3BucketOrigin.withOriginAccessControl(staticSiteBucket, {
            originAccessControl,
          }),
          cachePolicy: foreverCachePolicy,
          responseHeadersPolicy: immutableResponseHeadersPolicy,
          viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
          compress: true,
        },
      },
      errorResponses: [
        {
          httpStatus: 403,
          responseHttpStatus: 404,
          responsePagePath: '/404/index.html',
          ttl: cdk.Duration.seconds(30),
        },
        {
          httpStatus: 404,
          responseHttpStatus: 404,
          responsePagePath: '/404/index.html',
          ttl: cdk.Duration.seconds(30),
        },
      ],
    })

    // Suppress CDK Nag warnings for CloudFront - WAF and Geo restrictions not needed for static site
    NagSuppressions.addResourceSuppressions(distribution, [
      {
        id: 'AwsSolutions-CFR1',
        reason: 'Geo restrictions not required for public static website',
      },
      {
        id: 'AwsSolutions-CFR2',
        reason:
          'WAF not required for static website content without dynamic application logic',
      },
    ])

    // Route53 DNS Records - using CfnRecordSetGroup to match original CloudFormation template

    const recordSets = domainNames.flatMap((name) =>
      ['A', 'AAAA'].map((type) => ({
        name,
        type,
        aliasTarget: {
          dnsName: distribution.distributionDomainName,
          hostedZoneId: 'Z2FDTNDATAQYW2', // CloudFront hosted zone ID
        },
      }))
    )

    new route53.CfnRecordSetGroup(this, 'Route53RecordSetGroup', {
      hostedZoneId: zoneId,
      recordSets,
    })

    if (isMainBranch) {
      // Makes limulus.net the Bluesky handle for this DID. The DID stays the same if
      // the account moves to another PDS, so this record does not change with it.
      new route53.CfnRecordSet(this, 'AtprotoHandleRecord', {
        hostedZoneId: zoneId,
        name: '_atproto.limulus.net',
        type: 'TXT',
        ttl: '3600',
        resourceRecords: ['"did=did:plc:m26xajbedax5paqvfewsqona"'],
      })
    }

    // Outputs
    new cdk.CfnOutput(this, 'StaticSiteBucketName', {
      description: 'Name of the static site S3 bucket',
      value: staticSiteBucket.bucketName,
    })

    new cdk.CfnOutput(this, 'CloudFrontDistributionLogsBucketName', {
      description: 'Name of the CloudFront distribution logs S3 bucket',
      value: cloudFrontLogsBucket.bucketName,
    })

    new cdk.CfnOutput(this, 'LogProcessingSqsQueueArn', {
      description: 'ARN of the SQS queue for processing CloudFront logs',
      value: logProcessingQueue.queueArn,
    })
  }
}
