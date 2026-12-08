# Vita Zap 0.7.92 - botão Enviar da prévia de mídia e diálogo "Deseja descartar a seleção?"

- **Agente:** claude
- **Início:** 2026-12-08 BRT
- **Fim:** 2026-12-08
- **Status:** concluído
- **Branch:** `claude/magical-fermi-wrdxjy` (extensão; não se mescla com `main`)

## Objetivo

Falha real no WhatsApp do dono (0.7.91): campanha com texto + 1 anexo de imagem, envio automático ligado. O texto saiu e o anexo parou com
"botao_enviar_ausente: Não achei o botão Enviar na prévia de mídia". Achar o botão Enviar da prévia nova com segurança (nunca o relógio de
programar, nunca o microfone, nunca ambíguo), tratar o diálogo "Deseja descartar a seleção?" que o X da própria extensão abre, e deixar o
diagnóstico (retrato e relatório de falha) mostrar a prévia sem depender de print.

## Arquivos e áreas que vou tocar

- `extensoes/vita-zap/src/content/envio-humano.ts`, `selectors.ts`, `retrato.ts`, `execucao.ts` (só se preciso)
- `extensoes/vita-zap/tests/` (testes novos e o falso de anexo), `manifest`/`package*.json` (versão 0.7.92)
- `coordenacao/`

**Não vou tocar em:** `main`, servidor, cliente do CRM, qualquer pasta fora de `extensoes/vita-zap` e `coordenacao/`.

## Progresso

- [x] teste que reproduz o print (falha antes)
- [x] região ampliada + ícones novos, travas mantidas
- [x] diálogo "Descartar" só após o X da extensão
- [x] retrato e relatório com a prévia
- [x] versão, build, zip, commit e push

---

## Resultado

Região da prévia ampliada até a faixa do botão Enviar, ícones de enviar novos (ancorados, sem casar "schedule-send"), diálogo "Deseja descartar a seleção?" tratado só depois do X da extensão, relatório de falha e retrato com a prévia. Não validado no WhatsApp real.
