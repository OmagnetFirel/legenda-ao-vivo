# Legenda ao Vivo

Legendas automáticas em tempo real para lives, aulas, cultos e eventos, geradas **no seu próprio navegador**. Sem servidor, sem conta, sem custo.

*Live captions for streams, classes and events, generated in your own browser. The interface is available in Portuguese and English.*

## Como funciona

Há dois motores, e você escolhe na tela:

| Motor | Privacidade | Requisitos |
|---|---|---|
| **Whisper local** (padrão) | O áudio nunca sai do computador. Funciona offline depois do primeiro uso. | Qualquer navegador moderno. Rápido com WebGPU (Chrome/Edge); mais lento só com CPU. |
| **Web Speech** | O áudio é enviado ao serviço de reconhecimento do navegador (Google, no Chrome). | Chrome ou Edge. |

O Whisper roda com [transformers.js](https://huggingface.co/docs/transformers.js) num Web Worker. O microfone é lido a 16 kHz, um detector de voz simples separa as frases pelas pausas e cada frase vai para o modelo. Enquanto a pessoa ainda fala, uma versão provisória aparece na tela e é corrigida quando a frase termina. Frases que o Whisper costuma "inventar" no silêncio ("Obrigado.", "Legendas pela comunidade Amara.org") são descartadas.

Modelos: `tiny` (~40 MB), `base` (~80 MB) e `small` (~250 MB). Baixam uma vez e ficam no cache do navegador.

## Usando no OBS

1. Abra o app, escolha o microfone e clique em **Começar a legendar**.
2. Clique em **Abrir janela de legenda** e escolha o fundo **Verde (chroma key)**.
3. No OBS, adicione uma fonte **Captura de janela** apontando para essa janela e aplique o filtro **Chroma Key**.

A janela de legenda recebe o texto da página principal pelo `BroadcastChannel`, então as duas precisam estar abertas no mesmo navegador.

Ao parar, dá para baixar a transcrição em `.srt` (legenda com tempos) ou `.txt`.

## Desenvolvimento

```bash
pnpm install
pnpm dev        # http://localhost:5173
pnpm test       # testes do detector de voz e da exportação
pnpm check      # svelte-check / TypeScript
pnpm build      # gera dist/
```

Svelte 5 + Vite + TypeScript. O deploy no GitHub Pages é feito pelo workflow em `.github/workflows/deploy.yml` a cada push na `main`.

## Estrutura

- `src/lib/mic.ts`: captura do microfone em 16 kHz via AudioWorklet
- `src/lib/segmenter.ts`: detector de voz e cortes de frase
- `src/lib/whisper.worker.ts`: Whisper no Web Worker (WebGPU, com WASM como reserva)
- `src/lib/engines.ts`: motores Whisper e Web Speech com a mesma interface
- `src/lib/export.ts`: exportação SRT/TXT
- `src/App.svelte`, `src/Overlay.svelte`: tela de controle e janela de legenda

## Licença

MIT
