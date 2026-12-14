<script lang="ts">
  import Captions from './Captions.svelte';
  import Overlay from './Overlay.svelte';
  import { STRINGS } from './lib/i18n';
  import { MODELS, CHANNEL, loadSettings, saveSettings, type Settings, type OverlayState } from './lib/settings';
  import { WhisperEngine, WebSpeechEngine, webSpeechAvailable, type CaptionEngine, type EngineStatus } from './lib/engines';
  import { listMicrophones } from './lib/mic';
  import { toSrt, toTxt, download, type CaptionLine } from './lib/export';

  const isOverlay = new URLSearchParams(location.search).get('view') === 'overlay';

  let settings = $state<Settings>(loadSettings());
  const t = $derived(STRINGS[settings.uiLang]);

  let lines = $state<CaptionLine[]>([]);
  let partial = $state('');
  let status = $state<EngineStatus>({ kind: 'stopped' });
  let error = $state('');
  let running = $state(false);
  let starting = $state(false);
  let level = $state(0);
  let mics = $state<MediaDeviceInfo[]>([]);
  let engine: CaptionEngine | null = null;
  let nextId = 1;
  let transcriptEl: HTMLElement | undefined = $state();

  const hasWebSpeech = webSpeechAvailable();

  $effect(() => saveSettings($state.snapshot(settings)));
  $effect(() => {
    document.documentElement.lang = settings.uiLang === 'pt' ? 'pt-BR' : 'en';
  });

  // Keep the caption window in sync.
  const channel = isOverlay ? null : new BroadcastChannel(CHANNEL);
  function broadcast() {
    const msg: OverlayState = {
      lines: lines.slice(-settings.maxLines).map((l) => l.text),
      partial,
      settings: $state.snapshot(settings),
    };
    channel?.postMessage(msg);
  }
  $effect(() => {
    void lines.length;
    void partial;
    void JSON.stringify(settings);
    broadcast();
  });
  if (channel) channel.onmessage = (e) => e.data === 'hello' && broadcast();

  $effect(() => {
    if (isOverlay) return;
    void listMicrophones().then((m) => (mics = m)).catch(() => {});
  });

  // Level meter while listening.
  $effect(() => {
    if (!running) return;
    let raf = 0;
    const tick = () => {
      level = Math.min(1, (engine?.level() ?? 0) * 8);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  // Auto-scroll the transcript.
  $effect(() => {
    void lines.length;
    transcriptEl?.scrollTo({ top: transcriptEl.scrollHeight, behavior: 'smooth' });
  });

  async function start() {
    error = '';
    starting = true;
    const callbacks = {
      onPartial: (text: string) => (partial = text),
      onFinal: (text: string, startS: number, endS: number) => {
        lines.push({ id: nextId++, text, startS, endS });
      },
      onStatus: (s: EngineStatus) => (status = s),
      onError: (m: string) => (error = m),
    };
    engine =
      settings.engine === 'webspeech'
        ? new WebSpeechEngine(settings.language, callbacks)
        : new WhisperEngine(
            { model: settings.model, language: settings.language, preferGpu: settings.preferGpu, deviceId: settings.deviceId || undefined },
            callbacks,
          );
    try {
      await engine.start();
      running = true;
      // Labels are only filled in after microphone permission is granted.
      mics = await listMicrophones();
    } catch (e) {
      error = String((e as Error).message ?? e);
      engine.stop();
      engine = null;
    } finally {
      starting = false;
    }
  }

  function stop() {
    engine?.stop();
    engine = null;
    running = false;
    level = 0;
  }

  function openWindow() {
    window.open(`${location.pathname}?view=overlay`, 'legenda-ao-vivo-overlay', 'width=1280,height=360');
  }

  const stamp = () => new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');

  function fmt(s: number) {
    const m = Math.floor(s / 60);
    return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  }

  const statusText = $derived.by(() => {
    if (starting && status.kind === 'loading') {
      const pct = status.total ? Math.round((status.loaded / status.total) * 100) : 0;
      return `${t.loading} · ${pct}%`;
    }
    if (status.kind === 'ready') return `${t.ready}${status.device ? ` · ${status.device}` : ''}`;
    if (status.kind === 'listening') return t.listening;
    if (status.kind === 'loading') return t.loading;
    return t.stopped;
  });
</script>

{#if isOverlay}
  <Overlay />
{:else}
  <div class="page">
    <header class="top">
      <div class="brand">
        <span class="dot" class:live={running} aria-hidden="true"></span>
        <h1>Legenda ao Vivo</h1>
      </div>
      <div class="lang" role="group" aria-label="Idioma / Language">
        <button type="button" aria-pressed={settings.uiLang === 'pt'} onclick={() => (settings.uiLang = 'pt')}>PT</button>
        <button type="button" aria-pressed={settings.uiLang === 'en'} onclick={() => (settings.uiLang = 'en')}>EN</button>
      </div>
    </header>
    <p class="tagline">{t.tagline}</p>

    <div class="layout">
      <section class="stage-wrap" aria-label="Preview">
        <div class="stage">
          <Captions lines={lines.slice(-settings.maxLines).map((l) => l.text)} {partial} {settings} />
          {#if !lines.length && !partial}
            <p class="placeholder">{t.empty}</p>
          {/if}
        </div>

        <div class="controls">
          {#if running}
            <button class="primary stop" type="button" onclick={stop}>{t.stop}</button>
          {:else}
            <button class="primary" type="button" onclick={start} disabled={starting}>{t.start}</button>
          {/if}
          <span class="status" role="status">{statusText}</span>
          <div class="meter" aria-hidden="true"><div style:width="{level * 100}%"></div></div>
          <button class="ghost" type="button" onclick={openWindow}>{t.openWindow}</button>
        </div>
        {#if starting && status.kind === 'loading' && status.total}
          <progress max={status.total} value={status.loaded}></progress>
        {/if}
        {#if error}<p class="error" role="alert">{error}</p>{/if}
        <p class="hint">{t.openWindowHint}</p>

        <div class="transcript-head">
          <h2>{t.transcript}</h2>
          <div class="row">
            <button class="ghost small" type="button" disabled={!lines.length} onclick={() => download(`legenda-${stamp()}.srt`, toSrt(lines), 'application/x-subrip')}>{t.exportSrt}</button>
            <button class="ghost small" type="button" disabled={!lines.length} onclick={() => download(`legenda-${stamp()}.txt`, toTxt(lines))}>{t.exportTxt}</button>
            <button class="ghost small" type="button" disabled={!lines.length} onclick={() => (lines = [])}>{t.clear}</button>
          </div>
        </div>
        <ol class="transcript" bind:this={transcriptEl}>
          {#each lines as line (line.id)}
            <li><time>{fmt(line.startS)}</time><span>{line.text}</span></li>
          {/each}
        </ol>
      </section>

      <aside class="settings">
        <fieldset disabled={running || starting}>
          <legend>{t.engine}</legend>
          <label class="radio"><input type="radio" bind:group={settings.engine} value="whisper" /> {t.whisper}</label>
          <label class="radio"><input type="radio" bind:group={settings.engine} value="webspeech" disabled={!hasWebSpeech} /> {t.webspeech}</label>
          {#if !hasWebSpeech}<p class="hint">{t.noWebSpeech}</p>{/if}

          {#if settings.engine === 'whisper'}
            <label for="model">{t.model}</label>
            <select id="model" bind:value={settings.model}>
              {#each MODELS as m (m.id)}<option value={m.id}>{m.label} ({m.size})</option>{/each}
            </select>
            <p class="hint">{t.modelHint}</p>
            <label class="check"><input type="checkbox" bind:checked={settings.preferGpu} /> {t.useGpu}</label>
            <label for="mic">{t.mic}</label>
            <select id="mic" bind:value={settings.deviceId}>
              <option value="">{t.defaultMic}</option>
              {#each mics as m (m.deviceId)}{#if m.deviceId && m.deviceId !== 'default'}<option value={m.deviceId}>{m.label || m.deviceId.slice(0, 8)}</option>{/if}{/each}
            </select>
          {/if}

          <label for="lang">{t.spokenLang}</label>
          <select id="lang" bind:value={settings.language}>
            <option value="pt">Português</option>
            <option value="en">English</option>
          </select>
        </fieldset>

        <fieldset>
          <legend>{t.look}</legend>
          <label for="size">{t.fontSize}: {settings.fontSize}px</label>
          <input id="size" type="range" min="20" max="96" step="2" bind:value={settings.fontSize} />
          <label for="lines">{t.lines}: {settings.maxLines}</label>
          <input id="lines" type="range" min="1" max="4" bind:value={settings.maxLines} />
          <label for="pos">{t.position}</label>
          <select id="pos" bind:value={settings.position}>
            <option value="bottom">{t.bottom}</option>
            <option value="top">{t.top}</option>
          </select>
          <label for="look">{t.style}</label>
          <select id="look" bind:value={settings.look}>
            <option value="box">{t.box}</option>
            <option value="outline">{t.outline}</option>
          </select>
          <label for="bg">{t.background}</label>
          <select id="bg" bind:value={settings.background}>
            <option value="dark">{t.bgDark}</option>
            <option value="green">{t.bgGreen}</option>
            <option value="transparent">{t.bgTransparent}</option>
          </select>
        </fieldset>
        <p class="hint">{t.privacy}</p>
        <a class="hint" href="https://github.com/OmagnetFirel/legenda-ao-vivo">{t.source}</a>
      </aside>
    </div>
  </div>
{/if}
