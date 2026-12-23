#!/usr/bin/env node
import * as cdk from 'aws-cdk-lib'
import { AwsSolutionsChecks } from 'cdk-nag'

import { PROJECTS } from './projects.ts'
import { SignInStack } from './sign-in-stack.ts'

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`${name} must be set`)
  return value
}

const app = new cdk.App()

new SignInStack(app, 'limulus-net-sign-in', {
  description: 'The sign-in pool at id.limulus.net',
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: 'us-west-2' },
  zoneId: required('LIMULUS_DOT_NET_ZONE_ID'),
  certificateArn: required('LIMULUS_DOT_NET_CERTIFICATE_ARN'),
  projects: PROJECTS,
})

cdk.Aspects.of(app).add(new AwsSolutionsChecks({ verbose: true }))
