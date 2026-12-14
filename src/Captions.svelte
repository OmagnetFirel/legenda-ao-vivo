<script lang="ts">
  import type { Settings } from './lib/settings';

  let { lines, partial, settings }: { lines: string[]; partial: string; settings: Settings } = $props();

  const shown = $derived.by(() => {
    const all = partial ? [...lines, partial] : lines;
    return all.slice(-settings.maxLines);
  });
</script>

<div
  class="captions {settings.position} {settings.look}"
  style:font-size="{settings.fontSize}px"
  aria-live="polite"
>
  {#each shown as line, i (i + line)}
    <p class:partial={partial && i === shown.length - 1}><span>{line}</span></p>
  {/each}
</div>

<style>
  .captions {
    position: absolute;
    left: 0;
    right: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.15em;
    padding: 0.6em 5%;
    font-family: 'Inter', system-ui, sans-serif;
    font-weight: 600;
    line-height: 1.25;
    text-align: center;
  }
  .bottom {
    bottom: 0;
  }
  .top {
    top: 0;
  }
  p {
    margin: 0;
    max-width: 100%;
  }
  .box span {
    background: rgb(0 0 0 / 0.78);
    color: #fff;
    padding: 0.08em 0.35em;
    border-radius: 0.15em;
    box-decoration-break: clone;
    -webkit-box-decoration-break: clone;
  }
  .outline span {
    color: #fff;
    -webkit-text-stroke: 0.12em #000;
    paint-order: stroke fill;
  }
  .partial span {
    opacity: 0.8;
  }
</style>
