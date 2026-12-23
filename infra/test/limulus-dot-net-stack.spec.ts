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
