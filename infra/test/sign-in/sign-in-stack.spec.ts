import * as cdk from 'aws-cdk-lib'
import { Annotations, Match, Template } from 'aws-cdk-lib/assertions'
import { AwsSolutionsChecks } from 'cdk-nag'
import { describe, expect, test } from 'vitest'

import { PROJECTS, type Project } from '../../sign-in/projects.ts'
import { SignInStack } from '../../sign-in/sign-in-stack.ts'

const example: Project = {
  name: 'example',
  callbackUrls: ['https://example.limulus.net/callback'],
}

function createStack(projects: Project[] = [example]): SignInStack {
  return new SignInStack(new cdk.App(), 'TestStack', {
    env: { account: '123456789012', region: 'us-west-2' },
    zoneId: 'Z123456789ABCDEFGH',
    certificateArn: 'arn:aws:acm:us-east-1:123456789012:certificate/test-cert-id',
    projects,
  })
}

describe('SignInStack', () => {
  test('nobody can sign up, and the pool outlives its stack', () => {
    const stack = createStack()
    expect(stack.terminationProtection).toBe(true)
    Template.fromStack(stack).hasResource('AWS::Cognito::UserPool', {
      DeletionPolicy: 'Retain',
      Properties: {
        AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
        DeletionProtection: 'ACTIVE',
      },
    })
  })

  test('a password or a passkey signs in, and no password can be reset', () => {
    const template = Template.fromStack(createStack())
    template.hasResourceProperties('AWS::Cognito::UserPool', {
      AccountRecoverySetting: {
        RecoveryMechanisms: [{ Name: 'admin_only', Priority: 1 }],
      },
      Policies: {
        SignInPolicy: { AllowedFirstAuthFactors: ['PASSWORD', 'WEB_AUTHN'] },
      },
      WebAuthnRelyingPartyID: 'id.limulus.net',
      WebAuthnUserVerification: 'required',
    })
  })

  test('the sign-in pages are at id.limulus.net', () => {
    const template = Template.fromStack(createStack())
    template.hasResourceProperties('AWS::Cognito::UserPoolDomain', {
      Domain: 'id.limulus.net',
      ManagedLoginVersion: 2,
      CustomDomainConfig: { SecurityPolicy: 'TLS_V1_2_2021' },
    })
    for (const Type of ['A', 'AAAA']) {
      template.hasResourceProperties('AWS::Route53::RecordSet', {
        Name: 'id.limulus.net.',
        Type,
      })
    }
  })

  test('each project has a styled client that takes only the code grant', () => {
    const template = Template.fromStack(createStack([example, { ...example, name: 'b' }]))
    template.resourceCountIs('AWS::Cognito::UserPoolClient', 2)
    template.resourceCountIs('AWS::Cognito::ManagedLoginBranding', 2)
    template.allResourcesProperties('AWS::Cognito::UserPoolClient', {
      AllowedOAuthFlows: ['code'],
      AllowedOAuthScopes: ['openid'],
      CallbackURLs: example.callbackUrls,
      ExplicitAuthFlows: ['ALLOW_USER_AUTH'],
      GenerateSecret: false,
      RefreshTokenRotation: { Feature: 'ENABLED', RetryGracePeriodSeconds: 10 },
    })
  })

  test('a listed project has its own clients and an empty group', () => {
    const template = Template.fromStack(createStack(PROJECTS))
    template.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      ClientName: 'mystery',
      CallbackURLs: ['https://mystery.limulus.net/auth/callback'],
    })
    template.hasResourceProperties('AWS::Cognito::UserPoolClient', {
      ClientName: 'mystery-local',
      CallbackURLs: ['http://localhost:3000/auth/callback'],
    })
    template.hasResourceProperties('AWS::Cognito::UserPoolGroup', {
      GroupName: 'mystery-host',
    })
    template.resourceCountIs('AWS::Cognito::UserPoolUserToGroupAttachment', 0)
  })

  test('cdk-nag finds nothing', () => {
    const stack = createStack(PROJECTS)
    cdk.Aspects.of(stack).add(new AwsSolutionsChecks())
    const annotations = Annotations.fromStack(stack)
    const any = Match.stringLikeRegexp('AwsSolutions-.*')
    expect(annotations.findError('*', any).map((e) => e.entry.data)).toEqual([])
    expect(annotations.findWarning('*', any).map((e) => e.entry.data)).toEqual([])
  })
})
