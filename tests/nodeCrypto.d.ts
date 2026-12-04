// Minimal typing for the one node:crypto call used by tests/overlayFixtures.test.ts (the project has no @types/node).
declare module "node:crypto" {
  interface Hash {
    update(data: string, inputEncoding: "utf8"): Hash;
    digest(encoding: "hex"): string;
  }
  export function createHash(algorithm: "sha256"): Hash;
}
