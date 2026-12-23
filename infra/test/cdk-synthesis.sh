#!/bin/bash
# CDK synthesis test script
# Verifies CDK compilation and shows CDK Nag security feedback

set -e

echo "🔄 Running CDK synthesis test..."

# Change to project root directory to respect cdk.json configuration
cd "$(dirname "$0")/../.."

npx cdk synth --quiet

echo "✅ CDK synthesis completed successfully"