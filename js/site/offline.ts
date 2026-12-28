/** Saves the site for use without a network, and brings in new versions between page loads. */
declare const trustedTypes:
  | { createPolicy(name: string, rules: object): { createScriptURL(url: string): string } }
  | undefined;

/** A new version waits until this page has everything it needs, so that it never gets a mixture. */
function takeOver({ waiting }: ServiceWorkerRegistration): void {
  waiting?.postMessage('take over');
}

async function start(): Promise<void> {
  const home = new URL(document.documentElement.dataset['root'] ?? './', location.href);
  const address = new URL('sw.js', home).href;
  const policy =
    typeof trustedTypes === 'undefined'
      ? undefined
      : trustedTypes.createPolicy('offline', { createScriptURL: () => address });
  const { serviceWorker } = navigator;
  const registration = await serviceWorker.register(policy?.createScriptURL('') ?? address);
  takeOver(registration);
  registration.addEventListener('updatefound', () => {
    registration.installing?.addEventListener('statechange', () => takeOver(registration));
  });
  await serviceWorker.ready;
  const saved = document.getElementById('saved');
  if (saved) saved.textContent = 'This device has a copy, so you are ready to go offline.';
}

// Private windows and full disks may refuse, and then the site just needs a network.
const begin = (): void => void start().catch(() => undefined);
if ('serviceWorker' in navigator) {
  if (document.readyState === 'complete') begin();
  else window.addEventListener('load', begin);
}
