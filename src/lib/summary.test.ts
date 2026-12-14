import { describe, expect, it } from 'vitest';
import { extractiveSummary, parseKeyPoints, splitSentences } from './summary';

const MEETING = [
  'Bom, pessoal, vamos começar.',
  'O prazo da entrega do projeto mudou para sexta-feira que vem.',
  'Então a entrega do projeto fica na sexta e não mais na quarta.',
  'A Ana vai cuidar dos testes do aplicativo e o Bruno da documentação.',
  'Ah, alguém viu meu carregador?',
  'Os testes do aplicativo precisam rodar antes da entrega do projeto.',
  'Na próxima reunião a gente revisa a documentação.',
  'Tá bom, é isso.',
];

describe('extractiveSummary', () => {
  it('keeps the sentences about the main topic, in spoken order', () => {
    const s = extractiveSummary(MEETING, 'pt', 3);
    expect(s.method).toBe('extractive');
    expect(s.points.length).toBeGreaterThan(0);
    expect(s.points.length).toBeLessThanOrEqual(3);
    expect(s.points.join(' ')).toMatch(/entrega do projeto/);
    expect(s.points.join(' ')).not.toMatch(/carregador/);
    const order = s.points.map((p) => MEETING.findIndex((m) => m.includes(p)));
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('finds keywords without stopwords, keeping accents as spoken', () => {
    const s = extractiveSummary(MEETING, 'pt');
    expect(s.keywords).toContain('projeto');
    expect(s.keywords).toContain('entrega');
    expect(s.keywords).not.toContain('que');
    const accented = extractiveSummary(['O lançamento da versão mudou.', 'O lançamento da versão nova sai sexta.'], 'pt');
    expect(accented.keywords).toContain('lançamento');
    expect(accented.keywords).toContain('versão');
  });

  it('does not repeat near-identical sentences', () => {
    const s = extractiveSummary(
      ['The release moves to Friday.', 'The release moves to Friday, okay?', 'Testing starts on Monday morning.', 'Monday morning testing with the whole team.'],
      'en',
      3,
    );
    const releases = s.points.filter((p) => p.includes('release'));
    expect(releases.length).toBe(1);
  });

  it('returns empty when there is nothing to summarize', () => {
    expect(extractiveSummary([], 'pt').method).toBe('empty');
    expect(extractiveSummary(['ok', 'sim'], 'pt').method).toBe('empty');
  });
});

describe('helpers', () => {
  it('splits sentences and drops fillers', () => {
    expect(splitSentences(['Oi. Hoje falamos de Rust e WebGPU! Sim.'])).toEqual(['Hoje falamos de Rust e WebGPU!']);
  });

  it('parses key-point bullets', () => {
    expect(parseKeyPoints('* Prazo mudou para sexta.\n- Ana cuida dos testes.\n\n1. Revisar docs')).toEqual([
      'Prazo mudou para sexta.',
      'Ana cuida dos testes.',
      'Revisar docs',
    ]);
  });
});
