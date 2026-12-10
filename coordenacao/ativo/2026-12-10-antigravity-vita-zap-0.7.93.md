# Vita Zap 0.7.93: remover trava de campanha de outro atendente (manter apenas trava própria) e corrigir telefone na Prévia

- **Agente:** antigravity
- **Início:** 2026-12-10 14:05 BRT
- **Fim:** <preencha ao concluir>
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy`

## Objetivo

Pedido explícito do dono (admin): remover o bloqueio de intervalo de 14 dias quando quem enviou campanha foi OUTRO atendente (`meu: false`), pois vários atendentes podem abordar os mesmos clientes. Manter intactas: a trava de 14 dias para campanhas do PRÓPRIO atendente (neste computador ou em outro computador seu, `meu: true`), o "Não enviar mais" (opt-out) e a trava de agendamento futuro no CRM. Aproveitar para corrigir `precisaTelefone` em `Previa.tsx` para não excluir contatos que saíram do WhatsApp Web quando têm telefone conhecido.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/shared/equipe.ts`
- `extensoes/vita-zap/src/shared/filtros.ts`
- `extensoes/vita-zap/src/sidepanel/sincronia-equipe.ts`
- `extensoes/vita-zap/src/sidepanel/Previa.tsx`
- `extensoes/vita-zap/tests/equipe-regras.test.ts`
- `extensoes/vita-zap/tests/equipe-sincronia.test.ts`
- `extensoes/vita-zap/tests/equipe-filtros.test.ts`
- `extensoes/vita-zap/tests/trava-propria-093.test.ts` (novo)
- `extensoes/vita-zap/public/manifest.json`, `package.json`, `package-lock.json`, `README.md`
- `coordenacao/`

**Não vou tocar em:** `main`, `server/`, `client/`, `api/`, `envio-humano.ts`, `abrir-conversa.ts`.

## Progresso

- [ ] Atualizar regra de intervalo da equipe para considerar apenas envios próprios (`meu: true`)
- [ ] Corrigir `precisaTelefone` em `Previa.tsx` para contatos com `saiuDoWhatsapp`
- [ ] Atualizar testes existentes e adicionar `tests/trava-propria-093.test.ts`
- [ ] Subir versão para 0.7.93, rodar portões (`check`, `vitest`, `build`) e gerar zip local
- [ ] Fechar coordenação e publicar na branch `claude/magical-fermi-wrdxjy`
