<script lang="ts">
  import Captions from './Captions.svelte';
  import { CHANNEL, loadSettings, type OverlayState } from './lib/settings';

  let view = $state<OverlayState>({ lines: [], partial: '', settings: loadSettings() });

  $effect(() => {
    const ch = new BroadcastChannel(CHANNEL);
    ch.onmessage = (e: MessageEvent<OverlayState | 'hello'>) => {
      if (e.data !== 'hello') view = e.data;
    };
    ch.postMessage('hello');
    return () => ch.close();
  });

  $effect(() => {
    const bg = { dark: '#0b0b0c', green: '#00b140', transparent: 'transparent' }[view.settings.background];
    document.documentElement.style.background = bg;
    document.body.style.background = bg;
  });
</script>

<main class="overlay">
  <Captions lines={view.lines} partial={view.partial} settings={view.settings} />
</main>

<style>
  .overlay {
    position: fixed;
    inset: 0;
    overflow: hidden;
  }
</style>
