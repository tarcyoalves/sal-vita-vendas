# Vita Zap 0.7.69: guardar melhor, não perder campanha antiga, tudo mais didático

- **Agente:** claude
- **Início:** 2026-12-01
- **Fim:** (preencher ao concluir)
- **Status:** em andamento
- **Branch:** `claude/magical-fermi-wrdxjy` (main não será tocado)

## Objetivo
Backup automático diário em arquivo (downloads), período do follow-up configurável (21/45/60/90 dias), lista de campanhas guardadas, quadro "Situação agora", mensagens de zero explicadas, avisos nomeados nos Automáticos, cartão de extensão vazia.

## Arquivos e áreas que vou tocar
`extensoes/vita-zap/` apenas: `src/shared/{followup,exportar,banco,backup-automatico(novo),situacao-followup(novo),campanhas-guardadas(novo),automaticos}.ts`, `src/sidepanel/{Followup,Automaticos,Dados,CrmBackup,App,followup-motor,downloads(novo)}`, `public/manifest.json`, `package.json`, `package-lock.json`, testes, README.

**Não vou tocar em:** servidor/CRM da raiz, main, `npm run publicar`.

## Progresso
- [ ] implementação
- [ ] testes e portões
