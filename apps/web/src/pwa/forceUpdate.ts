/**
 * Forces a full PWA refresh: unregisters all service workers, clears Cache Storage,
 * and reloads the page so mobile browsers immediately fetch the latest deployed version.
 */
export async function forceAppUpdate(): Promise<void> {
  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations.map((reg) => reg.unregister()));
    }
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((key) => window.caches.delete(key)));
    }
  } catch {
    // Proceed to reload even if cache/SW cleanup partially fails
  } finally {
    window.location.reload();
  }
}
