export interface Project {
  /** Names the project's app client. Changing it replaces the client and its id. */
  name: string
  /** Where Cognito may send a signed-in browser, each an exact address. */
  callbackUrls: string[]
  /** Where Cognito may send a browser that signed out. */
  logoutUrls?: string[]
  /**
   * Groups the project reads from the ID token's `cognito:groups`. A group starts empty,
   * and someone is in it only once added by hand. Every project's tokens name them all.
   */
  groups?: string[]
}

/** The projects that sign people in at id.limulus.net, each with an app client of its own. */
export const PROJECTS: Project[] = [
  {
    name: 'mystery',
    callbackUrls: ['https://mystery.limulus.net/auth/callback'],
    groups: ['mystery-host'],
  },
  {
    // Apart from `mystery`, so the hosted project refuses a token got through localhost.
    name: 'mystery-local',
    callbackUrls: ['http://localhost:3000/auth/callback'],
  },
  {
    name: 'apps',
    callbackUrls: ['https://apps.limulus.net/auth/callback'],
    groups: ['apps-installer'],
  },
]
