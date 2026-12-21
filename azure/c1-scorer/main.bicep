targetScope = 'resourceGroup'

@description('Region for the C1 Bloom on-demand scoring service.')
param location string = resourceGroup().location

@description('Published public GHCR image. The app itself does not run an LLM.')
param image string

@secure()
@description('Shared server-to-server secret used by Mirus to call the scorer.')
param c1BloomApiSecret string

@description('Maximum active replicas. Keep at one to cap concurrent spend.')
param maxReplicas int = 1

var appName = 'mirus-c1-scorer'
var environmentName = 'mirus-c1-scorer-env'

resource managedEnvironment 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: environmentName
  location: location
  properties: {
    appLogsConfiguration: {
      destination: 'none'
    }
  }
}

resource scorer 'Microsoft.App/containerApps@2024-03-01' = {
  name: appName
  location: location
  properties: {
    managedEnvironmentId: managedEnvironment.id
    configuration: {
      activeRevisionsMode: 'Single'
      ingress: {
        external: true
        targetPort: 8000
        transport: 'auto'
        allowInsecure: false
      }
      secrets: [
        {
          name: 'c1-bloom-api-secret'
          value: c1BloomApiSecret
        }
      ]
    }
    template: {
      containers: [
        {
          name: 'c1-scorer'
          image: image
          resources: {
            cpu: json('1.0')
            memory: '2Gi'
          }
          env: [
            {
              name: 'C1_BLOOM_API_SECRET'
              secretRef: 'c1-bloom-api-secret'
            }
          ]
          probes: [
            {
              type: 'Readiness'
              httpGet: {
                path: '/healthz'
                port: 8000
                scheme: 'HTTP'
              }
              initialDelaySeconds: 5
              periodSeconds: 20
              timeoutSeconds: 3
              failureThreshold: 6
            }
          ]
        }
      ]
      scale: {
        minReplicas: 0
        maxReplicas: maxReplicas
        rules: [
          {
            name: 'http-requests'
            http: {
              metadata: {
                concurrentRequests: '1'
              }
            }
          }
        ]
      }
    }
  }
}

output scorerUrl string = 'https://${scorer.properties.configuration.ingress.fqdn}'
