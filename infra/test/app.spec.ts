import { LogicalIdMapper } from '@matthewbonig/cdk-logical-id-mapper'
import * as cdk from 'aws-cdk-lib'
import { Template } from 'aws-cdk-lib/assertions'
import { describe, test, expect } from 'vitest'

import { createApp } from '../bin/app.ts'

describe('App deployment logic', () => {
  describe('Logical ID mapping', () => {
    test('applies logical ID mapping for production resources', () => {
      const app = createApp()

      // The app should automatically apply logical ID mapping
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
  })

  describe('Domain configuration', () => {
    test('serves the production domains', () => {
      const app = createApp()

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
  })
})
