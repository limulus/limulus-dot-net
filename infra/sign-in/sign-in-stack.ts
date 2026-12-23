import * as cdk from 'aws-cdk-lib'
import * as certificatemanager from 'aws-cdk-lib/aws-certificatemanager'
import * as cognito from 'aws-cdk-lib/aws-cognito'
import * as route53 from 'aws-cdk-lib/aws-route53'
import * as targets from 'aws-cdk-lib/aws-route53-targets'
import { NagSuppressions } from 'cdk-nag'
import type { Construct } from 'constructs'

import { brandingAssets, brandingSettings } from './branding.ts'
import type { Project } from './projects.ts'

export const SIGN_IN_DOMAIN = 'id.limulus.net'

export interface SignInStackProps extends cdk.StackProps {
  zoneId: string
  /** A certificate in us-east-1 that covers {@link SIGN_IN_DOMAIN}. */
  certificateArn: string
  projects: Project[]
}

/**
 * The user pool behind id.limulus.net, where people sign in with a password or a passkey.
 * Nobody can sign up or reset a password: README.md says how accounts are made.
 *
 * The username, email and relying party settings are permanent: changing the first two
 * needs a new pool, and changing the last drops every registered passkey.
 */
export class SignInStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props: SignInStackProps) {
    super(scope, id, { ...props, terminationProtection: true })

    const pool = new cognito.UserPool(this, 'Pool', {
      userPoolName: 'limulus-net',
      featurePlan: cognito.FeaturePlan.ESSENTIALS,
      selfSignUpEnabled: false,
      signInAliases: { email: true },
      signInCaseSensitive: false,
      standardAttributes: { email: { required: true, mutable: true } },
      autoVerify: { email: true },
      keepOriginal: { email: true },
      accountRecovery: cognito.AccountRecovery.NONE,
      mfa: cognito.Mfa.OFF,
      passwordPolicy: {
        minLength: 16,
        requireDigits: true,
        requireLowercase: true,
        requireSymbols: true,
        requireUppercase: true,
        tempPasswordValidity: cdk.Duration.days(1),
      },
      signInPolicy: { allowedFirstAuthFactors: { password: true, passkey: true } },
      passkeyRelyingPartyId: SIGN_IN_DOMAIN,
      passkeyUserVerification: cognito.PasskeyUserVerification.REQUIRED,
      userInvitation: {
        emailSubject: 'Your limulus.net account',
        emailBody:
          'Your limulus.net account is ready. Sign in as {username} with the temporary ' +
          'password {####}, which lasts one day, and choose your own.',
      },
      deletionProtection: true,
      removalPolicy: cdk.RemovalPolicy.RETAIN,
    })

    NagSuppressions.addResourceSuppressions(pool, [
      {
        id: 'AwsSolutions-COG2',
        reason:
          'Accounts are made by hand, for people trusted to use a strong password or a passkey',
      },
      {
        id: 'AwsSolutions-COG3',
        reason: 'Threat protection needs the Plus plan, which one user does not warrant',
      },
      {
        id: 'AwsSolutions-COG8',
        reason: 'Essentials has passkeys and managed login; Plus adds nothing used here',
      },
    ])

    const domain = pool.addDomain('Domain', {
      customDomain: {
        domainName: SIGN_IN_DOMAIN,
        certificate: certificatemanager.Certificate.fromCertificateArn(
          this,
          'Certificate',
          props.certificateArn
        ),
      },
      managedLoginVersion: cognito.ManagedLoginVersion.NEWER_MANAGED_LOGIN,
    })
    const cfnDomain = domain.node.defaultChild as cognito.CfnUserPoolDomain
    cfnDomain.addPropertyOverride('CustomDomainConfig.SecurityPolicy', 'TLS_V1_2_2021')

    const zone = route53.HostedZone.fromHostedZoneAttributes(this, 'Zone', {
      hostedZoneId: props.zoneId,
      zoneName: 'limulus.net',
    })
    const record = {
      zone,
      recordName: SIGN_IN_DOMAIN,
      // UserPoolDomainTarget would add a Lambda to look this name up.
      target: route53.RecordTarget.fromAlias({
        bind: () => ({
          dnsName: domain.cloudFrontEndpoint,
          hostedZoneId: targets.CloudFrontTarget.getHostedZoneId(this),
        }),
      }),
    }
    new route53.ARecord(this, 'ARecord', record)
    new route53.AaaaRecord(this, 'AaaaRecord', record)

    for (const project of props.projects) this.addProject(pool, project)

    new cdk.CfnOutput(this, 'UserPoolId', { value: pool.userPoolId })
    new cdk.CfnOutput(this, 'Issuer', {
      description: 'The issuer every token names',
      value: `https://cognito-idp.${this.region}.amazonaws.com/${pool.userPoolId}`,
    })
  }

  /**
   * A public app client, for the authorization code grant with PKCE. Cognito cannot be
   * made to demand PKCE, so the project has to send it.
   */
  private addProject(pool: cognito.UserPool, project: Project): void {
    const client = pool.addClient(`${project.name}-client`, {
      userPoolClientName: project.name,
      generateSecret: false,
      authFlows: { user: true },
      oAuth: {
        flows: { authorizationCodeGrant: true },
        scopes: [cognito.OAuthScope.OPENID],
        callbackUrls: project.callbackUrls,
        logoutUrls: project.logoutUrls,
      },
      supportedIdentityProviders: [cognito.UserPoolClientIdentityProvider.COGNITO],
      preventUserExistenceErrors: true,
      enableTokenRevocation: true,
      accessTokenValidity: cdk.Duration.hours(1),
      idTokenValidity: cdk.Duration.hours(1),
      refreshTokenValidity: cdk.Duration.days(30),
      // Each refresh replaces the refresh token, so a copied one soon stops working. Given,
      // this also leaves out the SDK's refresh flow, which Cognito refuses beside it.
      refreshTokenRotationGracePeriod: cdk.Duration.seconds(10),
    })
    for (const groupName of project.groups ?? []) {
      new cognito.CfnUserPoolGroup(this, `${groupName}-group`, {
        userPoolId: pool.userPoolId,
        groupName,
      })
    }

    // Managed login serves an app client only once the client has a style.
    new cognito.CfnManagedLoginBranding(this, `${project.name}-style`, {
      userPoolId: pool.userPoolId,
      clientId: client.userPoolClientId,
      settings: brandingSettings,
      assets: brandingAssets,
    })

    new cdk.CfnOutput(this, `${project.name}-client-id`, {
      value: client.userPoolClientId,
    })
  }
}
