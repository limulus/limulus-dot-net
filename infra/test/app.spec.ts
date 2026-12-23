import { LogicalIdMapper } from '@matthewbonig/cdk-logical-id-mapper'
import * as cdk from 'aws-cdk-lib'
import { Template } from 'aws-cdk-lib/assertions'
import { describe, test, expect } from 'vitest'

import { createApp } from '../bin/app.ts'

describe('App deployment logic', () => {
  describe('Logical ID mapping', () => {
    test('main branch applies logical ID mapping for production resources', () => {
      const app = createApp({
        branchName: 'main',
      })

      // The app should automatically apply logical ID mapping for main branch
      const stack = app.node.findChild('limulus-dot-net-main') as cdk.Stack
      expect(stack).toBeDefined()

      // Check if LogicalIdMapper aspect was applied
      const aspects = cdk.Aspects.of(stack).all
      const hasLogicalIdMapper = aspects.some((aspect) => aspect instanceof LogicalIdMapper)
      expect(hasLogicalIdMapper).toBe(true)

      const template = Template.fromStack(stack)
      const resources = template.toJSON().Resources

      // Verify mapped logical IDs are present for critical production resources
      expect(resources).toHaveProperty('StaticSiteBucket')
      expect(resources).toHaveProperty('CloudFrontDistributionLogsBucket')
      expect(resources).toHaveProperty('CloudFrontDistribution')

      // Verify auto-generated IDs are NOT present
      expect(resources).not.toHaveProperty('StaticSiteBucket8958EE3F')
      expect(resources).not.toHaveProperty('CloudFrontDistributionLogsBucketA229EF73')
      expect(resources).not.toHaveProperty('CloudFrontDistributionBA64CE3A')
    })

    test('feature branch does NOT apply logical ID mapping', () => {
      const app = createApp({
        branchName: 'feature',
      })

      const stack = app.node.findChild('limulus-dot-net-feature') as cdk.Stack
      expect(stack).toBeDefined()

      // Check that NO LogicalIdMapper aspect was applied
      const aspects = cdk.Aspects.of(stack).all
      const hasLogicalIdMapper = aspects.some((aspect) => aspect instanceof LogicalIdMapper)
      expect(hasLogicalIdMapper).toBe(false)

      const template = Template.fromStack(stack)
      const resources = template.toJSON().Resources

      // Should NOT have the mapped logical IDs
      expect(resources).not.toHaveProperty('StaticSiteBucket')
      expect(resources).not.toHaveProperty('CloudFrontDistributionLogsBucket')
      expect(resources).not.toHaveProperty('CloudFrontDistribution')
    })
  })

  describe('Branch-specific configuration', () => {
    test('main branch creates production domain configuration', () => {
      const app = createApp({
        branchName: 'main',
      })

      const stack = app.node.findChild('limulus-dot-net-main') as cdk.Stack
      const template = Template.fromStack(stack)

      // Check CloudFront distribution has production domains
      template.hasResourceProperties('AWS::CloudFront::Distribution', {
        DistributionConfig: {
          Aliases: ['limulus.net', 'www.limulus.net'],
        },
      })

      // Check Route53 RecordSetGroup for production domains
      template.hasResourceProperties('AWS::Route53::RecordSetGroup', {
        RecordSets: [
          {
            Name: 'limulus.net',
            Type: 'A',
          },
          {
            Name: 'limulus.net',
            Type: 'AAAA',
          },
          {
            Name: 'www.limulus.net',
            Type: 'A',
          },
          {
            Name: 'www.limulus.net',
            Type: 'AAAA',
          },
        ],
      })

      // Check the Bluesky handle record
      template.hasResourceProperties('AWS::Route53::RecordSet', {
        Name: '_atproto.limulus.net',
        Type: 'TXT',
        ResourceRecords: ['"did=did:plc:m26xajbedax5paqvfewsqona"'],
      })
    })

    test('feature branch creates branch-specific domain configuration', () => {
      const app = createApp({
        branchName: 'feature',
      })

      const stack = app.node.findChild('limulus-dot-net-feature') as cdk.Stack
      const template = Template.fromStack(stack)

      // Check CloudFront distribution has feature branch domain
      template.hasResourceProperties('AWS::CloudFront::Distribution', {
        DistributionConfig: {
          Aliases: ['preview-feature.limulus.net'],
        },
      })

      // Check Route53 RecordSetGroup for feature branch domain
      template.hasResourceProperties('AWS::Route53::RecordSetGroup', {
        RecordSets: [
          {
            Name: 'preview-feature.limulus.net',
            Type: 'A',
          },
          {
            Name: 'preview-feature.limulus.net',
            Type: 'AAAA',
          },
        ],
      })

      // Branch deploys share the zone, so they must not claim the handle
      template.resourceCountIs('AWS::Route53::RecordSet', 0)
    })

    test('a branch cannot claim the hostname of a service', () => {
      const app = createApp({ branchName: 'id' })
      const template = Template.fromStack(
        app.node.findChild('limulus-dot-net-id') as cdk.Stack
      )
      template.hasResourceProperties('AWS::CloudFront::Distribution', {
        DistributionConfig: { Aliases: ['preview-id.limulus.net'] },
      })
    })

    test.each(['a.b', 'Feature', 'under_score', 'trailing-', 'x'.repeat(60)])(
      'refuses the branch name %s',
      (branchName) => {
        expect(() => createApp({ branchName })).toThrow(
          /cannot be a preview hostname|Stack name must match/
        )
      }
    )
  })
})
