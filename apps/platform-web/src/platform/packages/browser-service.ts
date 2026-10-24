import { IndexedDbPackageRepository } from "./indexeddb-repository";
import type { PackageRepository } from "./repository";
import { PackagePlatformService } from "./service";

export interface BrowserPackageServiceOptions {
  readonly repository?: PackageRepository;
  readonly indexedDbFactory?: IDBFactory;
}

export function createBrowserPackageService(
  options: BrowserPackageServiceOptions = {}
): PackagePlatformService {
  const repository =
    options.repository ??
    new IndexedDbPackageRepository(
      options.indexedDbFactory ?? globalThis.indexedDB
    );
  return new PackagePlatformService(repository);
}

let browserServicePromise: Promise<PackagePlatformService> | null = null;

/** Narrow feature boundary: callers receive only an initialized service. */
export function getBrowserPackageService(): Promise<PackagePlatformService> {
  if (!browserServicePromise) {
    const service = createBrowserPackageService();
    browserServicePromise = service.initialize().then(() => service);
  }
  return browserServicePromise;
}
