import * as cdk from 'aws-cdk-lib'
import { Template } from 'aws-cdk-lib/assertions'
import { describe, test, expect } from 'vitest'

import { LimulusDotNetStack } from '../lib/limulus-dot-net-stack.ts'

describe('LimulusDotNetStack', () => {
  test('main branch creates expected resources', () => {
    const app = new cdk.App()
    const stack = new LimulusDotNetStack(app, 'TestStack', {
      branchName: 'main',
    })

    const template = Template.fromStack(stack)
    expect(template.toJSON()).toMatchSnapshot()
  })

  test('feature branch creates expected resources', () => {
    const app = new cdk.App()
    const stack = new LimulusDotNetStack(app, 'TestStack', {
      branchName: 'cdk',
    })

    const template = Template.fromStack(stack)
    expect(template.toJSON()).toMatchSnapshot()
  })

  test('the zone ID and certificate ARN are parameters, not template values', () => {
    const app = new cdk.App()
    const stack = new LimulusDotNetStack(app, 'TestStack', { branchName: 'main' })

    const template = Template.fromStack(stack)
    template.hasParameter('HostedZoneId', { Type: 'String' })
    template.hasParameter('CertificateArn', { Type: 'String' })
  })

  describe('buckets', () => {
    const resourcesOf = (branchName: string, type: string) => {
      const stack = new LimulusDotNetStack(new cdk.App(), 'TestStack', { branchName })
      return Object.values(Template.fromStack(stack).findResources(type))
    }

    test.each(['AWS::S3::Bucket', 'Custom::S3AutoDeleteObjects'])(
      'main keeps every %s when the stack is deleted',
      (type) => {
        const resources = resourcesOf('main', type)
        expect(resources).toHaveLength(2)
        for (const resource of resources) {
          expect(resource.DeletionPolicy).toBe('Retain')
          expect(resource.UpdateReplacePolicy).toBe('Retain')
        }
      }
    )

    test('a preview deletes its buckets with the stack', () => {
      for (const bucket of resourcesOf('test', 'AWS::S3::Bucket')) {
        expect(bucket.DeletionPolicy).toBe('Delete')
      }
    })

    test('every bucket blocks public access', () => {
      for (const bucket of resourcesOf('main', 'AWS::S3::Bucket')) {
        expect(bucket.Properties.PublicAccessBlockConfiguration).toEqual({
          BlockPublicAcls: true,
          BlockPublicPolicy: true,
          IgnorePublicAcls: true,
          RestrictPublicBuckets: true,
        })
      }
    })
  })

  test('both response headers policies send the security headers', () => {
    const stack = new LimulusDotNetStack(new cdk.App(), 'TestStack', { branchName: 'main' })
    const policies = Object.values(
      Template.fromStack(stack).findResources('AWS::CloudFront::ResponseHeadersPolicy')
    )
    expect(policies).toHaveLength(2)
    for (const policy of policies) {
      expect(
        Object.keys(
          policy.Properties.ResponseHeadersPolicyConfig.SecurityHeadersConfig
        ).sort()
      ).toEqual([
        'ContentSecurityPolicy',
        'ContentTypeOptions',
        'ReferrerPolicy',
        'StrictTransportSecurity',
      ])
    }
  })

  test('stack has required outputs', () => {
    const app = new cdk.App()
    const stack = new LimulusDotNetStack(app, 'TestStack', {
      branchName: 'test',
    })

    const template = Template.fromStack(stack)

    // Verify outputs exist
    template.hasOutput('StaticSiteBucketName', {})
    template.hasOutput('CloudFrontDistributionLogsBucketName', {})
    template.hasOutput('LogProcessingSqsQueueArn', {})
  })
})
