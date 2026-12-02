import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Copy, Download, KeyRound, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { trpc } from '../lib/trpc';
import { useAuth } from '../_core/hooks/useAuth';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/input';
import { Label } from '../components/ui/label';
import { Switch } from '../components/ui/switch';
import { AccessDenied, Page, PageHeader, Panel, PanelHeader } from '../components/layout/Page';

/** QR do otpauth:// desenhado no próprio navegador (lib qrcode, sem CDN). Falhou? Sobra a chave em texto. */
function QrOtp({ uri }: { uri: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [falhou, setFalhou] = useState(false);
  useEffect(() => {
    let vivo = true;
    import('qrcode')
      .then(m => m.toDataURL(uri, { margin: 1, width: 192, errorCorrectionLevel: 'M' }))
      .then(url => { if (vivo) setSrc(url); })
      .catch(() => { if (vivo) setFalhou(true); });
    return () => { vivo = false; };
  }, [uri]);
  if (falhou) return <p className="text-xs text-amber-700">Não consegui desenhar o QR. Use a chave em texto abaixo.</p>;
  if (!src) return <div className="h-48 w-48 animate-pulse rounded-md bg-slate-100" aria-hidden="true" />;
  return <img src={src} alt="QR code para o aplicativo autenticador" width={192} height={192} className="rounded-md border border-slate-200 bg-white p-1" />;
}

const agrupar = (s: string) => s.replace(/(.{4})/g, '$1 ').trim();

function CodigosRecuperacao({ codigos, onFechar }: { codigos: string[]; onFechar: () => void }) {
  const [guardei, setGuardei] = useState(false);
  const texto = `Sal Vita CRM - códigos de recuperação (cada um vale uma vez)\n\n${codigos.join('\n')}\n`;
  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto); toast.success('Códigos copiados.'); }
    catch { toast.error('Não consegui copiar. Anote os códigos à mão.'); }
  };
  const baixar = () => {
    const url = URL.createObjectURL(new Blob([texto], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url; a.download = 'codigos-recuperacao-sal-vita.txt'; a.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="space-y-3 p-4">
      <p role="alert" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
        <strong>Guarde estes 8 códigos agora.</strong> Eles aparecem só esta vez. Se você perder o celular, cada código
        entra uma vez no lugar do código do aplicativo. Guarde num lugar seguro (papel no cofre ou gerenciador de senhas).
      </p>
      <ul className="grid grid-cols-2 gap-2 font-mono text-sm sm:grid-cols-4" aria-label="Códigos de recuperação">
        {codigos.map(c => <li key={c} className="select-all rounded border border-slate-200 bg-slate-50 px-2 py-1.5 text-center">{c}</li>)}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" size="sm" onClick={copiar}><Copy aria-hidden="true" /> Copiar</Button>
        <Button type="button" variant="outline" size="sm" onClick={baixar}><Download aria-hidden="true" /> Baixar .txt</Button>
      </div>
      <label className="flex items-start gap-2 text-sm text-slate-700">
        <input type="checkbox" className="mt-1" checked={guardei} onChange={e => setGuardei(e.target.checked)} />
        Já guardei os códigos em lugar seguro.
      </label>
      <Button type="button" disabled={!guardei} onClick={onFechar}>Concluir</Button>
    </div>
  );
}

export default function SegurancaConta() {
  const { user, loading } = useAuth();
  const utils = trpc.useUtils();
  const isAdmin = user?.role === 'admin';
  const status = trpc.auth.totpStatus.useQuery(undefined, { enabled: isAdmin, retry: false });

  const start = trpc.auth.totpSetupStart.useMutation();
  const confirm = trpc.auth.totpSetupConfirm.useMutation();
  const disable = trpc.auth.totpDisable.useMutation();
  const regen = trpc.auth.totpRegenerateRecovery.useMutation();
  const setRequired = trpc.auth.totpSetRequired.useMutation();

  const [senha, setSenha] = useState('');
  const [setup, setSetup] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [codigo, setCodigo] = useState('');
  const [codigos, setCodigos] = useState<string[] | null>(null);
  const [desligando, setDesligando] = useState(false);
  const [codDes, setCodDes] = useState('');
  const [senhaDes, setSenhaDes] = useState('');
  const [codRegen, setCodRegen] = useState('');
  const [regenerando, setRegenerando] = useState(false);

  useEffect(() => { document.title = 'Segurança da conta · Sal Vita CRM'; }, []);

  const atualizar = async () => {
    await Promise.all([utils.auth.totpStatus.invalidate(), utils.auth.me.invalidate()]);
  };
  const erro = (e: unknown) => toast.error(e instanceof Error ? e.message : 'Não foi possível concluir.');

  if (loading) return null;
  if (!isAdmin) return <Page><AccessDenied area="Segurança da conta" hint="A dupla verificação é exclusiva de administradores." /></Page>;

  const ativo = status.data?.enabled === true;
  const enabledAt = status.data?.enabledAt ? new Date(status.data.enabledAt) : null;

  return (
    <Page>
      <PageHeader title="Segurança da conta" description="Dupla verificação com o aplicativo autenticador: além da senha, o login pede um código de 6 dígitos que muda a cada 30 segundos." />

      {user?.mustSetupTotp && (
        <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
          A empresa exige dupla verificação para administradores. Ative abaixo para voltar a usar o painel.
        </p>
      )}

      <Panel>
        <PanelHeader
          title={<span className="inline-flex items-center gap-2">{ativo ? <ShieldCheck size={16} className="text-green-600" aria-hidden="true" /> : <ShieldAlert size={16} className="text-amber-600" aria-hidden="true" />} Dupla verificação (TOTP)</span>}
          description={status.isLoading ? 'Carregando…' : ativo ? `Ativa${enabledAt ? ` desde ${enabledAt.toLocaleDateString('pt-BR')}` : ''}. Códigos de recuperação restantes: ${status.data?.recoveryCodesLeft ?? 0}.` : 'Desativada: sua conta de administrador está protegida só pela senha.'}
        />

        {codigos ? (
          <CodigosRecuperacao codigos={codigos} onFechar={() => { setCodigos(null); setCodRegen(''); setRegenerando(false); void atualizar(); }} />
        ) : !ativo && !setup ? (
          <div className="space-y-3 p-4">
            <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-600">
              <li>Instale no celular um aplicativo autenticador (Google Authenticator, Microsoft Authenticator, Authy, 1Password...).</li>
              <li>Digite a sua senha aqui e clique em <strong>Começar</strong>.</li>
              <li>No aplicativo, escolha "adicionar conta" e leia o QR (ou digite a chave).</li>
              <li>Digite o código de 6 dígitos que o aplicativo mostrar. Pronto: aparecem 8 códigos de recuperação para guardar.</li>
            </ol>
            <form
              className="max-w-sm space-y-2"
              onSubmit={async (e) => {
                e.preventDefault();
                try { setSetup(await start.mutateAsync({ password: senha })); setSenha(''); } catch (err) { erro(err); }
              }}
            >
              <Label htmlFor="seg-senha">Sua senha atual</Label>
              <Input id="seg-senha" type="password" autoComplete="current-password" value={senha} onChange={e => setSenha(e.target.value)} required />
              <Button type="submit" disabled={start.isPending}>{start.isPending ? <Loader2 className="animate-spin" /> : <KeyRound aria-hidden="true" />} Começar</Button>
            </form>
          </div>
        ) : !ativo && setup ? (
          <div className="space-y-4 p-4">
            <div className="flex flex-col gap-4 sm:flex-row">
              <QrOtp uri={setup.otpauthUri} />
              <div className="min-w-0 space-y-1 text-sm text-slate-600">
                <p>Não consegue ler o QR? No aplicativo, escolha digitar a chave e informe:</p>
                <p className="select-all break-all rounded border border-slate-200 bg-slate-50 px-2 py-1.5 font-mono text-sm text-slate-900">{agrupar(setup.secret)}</p>
                <p className="text-xs text-slate-500">Tipo: baseado em tempo (TOTP), 6 dígitos, 30 segundos. Esta chave só aparece agora; não a envie a ninguém.</p>
              </div>
            </div>
            <form
              className="max-w-sm space-y-2"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const r = await confirm.mutateAsync({ code: codigo });
                  setCodigo(''); setSetup(null); setCodigos(r.recoveryCodes);
                  toast.success('Dupla verificação ativada.');
                } catch (err) { erro(err); }
              }}
            >
              <Label htmlFor="seg-codigo">Código de 6 dígitos mostrado no aplicativo</Label>
              <Input id="seg-codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={codigo} onChange={e => setCodigo(e.target.value)} required />
              <div className="flex gap-2">
                <Button type="submit" disabled={confirm.isPending}>{confirm.isPending && <Loader2 className="animate-spin" />} Confirmar e ativar</Button>
                <Button type="button" variant="ghost" onClick={() => { setSetup(null); setCodigo(''); }}>Cancelar</Button>
              </div>
            </form>
          </div>
        ) : (
          <div className="space-y-4 p-4">
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" size="sm" onClick={() => { setRegenerando(r => !r); setDesligando(false); }}>Gerar novos códigos de recuperação</Button>
              <Button type="button" variant="outline" size="sm" onClick={() => { setDesligando(d => !d); setRegenerando(false); }}>Desativar</Button>
            </div>
            {regenerando && (
              <form
                className="max-w-sm space-y-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try { const r = await regen.mutateAsync({ code: codRegen }); setCodigos(r.recoveryCodes); } catch (err) { erro(err); }
                }}
              >
                <p className="text-sm text-slate-600">Os códigos antigos deixam de valer. Confirme com o código do aplicativo.</p>
                <Label htmlFor="seg-regen">Código do aplicativo</Label>
                <Input id="seg-regen" inputMode="numeric" autoComplete="one-time-code" value={codRegen} onChange={e => setCodRegen(e.target.value)} required />
                <Button type="submit" disabled={regen.isPending}>Gerar</Button>
              </form>
            )}
            {desligando && (
              <form
                className="max-w-sm space-y-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await disable.mutateAsync({ password: senhaDes, code: codDes });
                    setSenhaDes(''); setCodDes(''); setDesligando(false);
                    toast.success('Dupla verificação desativada.');
                    await atualizar();
                  } catch (err) { erro(err); }
                }}
              >
                <p className="text-sm text-slate-600">Para desativar, confirme a senha e um código (do aplicativo ou de recuperação).</p>
                <Label htmlFor="seg-des-senha">Senha</Label>
                <Input id="seg-des-senha" type="password" autoComplete="current-password" value={senhaDes} onChange={e => setSenhaDes(e.target.value)} required />
                <Label htmlFor="seg-des-cod">Código</Label>
                <Input id="seg-des-cod" autoComplete="one-time-code" value={codDes} onChange={e => setCodDes(e.target.value)} required />
                <Button type="submit" variant="destructive" disabled={disable.isPending}>Desativar dupla verificação</Button>
              </form>
            )}
          </div>
        )}
      </Panel>

      <Panel>
        <PanelHeader
          title="Exigir dupla verificação para administradores"
          description="Desligado por padrão. Ligado, todo administrador que ainda não ativou só consegue abrir esta tela até ativar."
          actions={
            <Switch
              aria-label="Exigir dupla verificação para administradores"
              checked={status.data?.requiredForAdmins === true}
              disabled={setRequired.isPending || status.isLoading || (!ativo && status.data?.requiredForAdmins !== true)}
              onCheckedChange={async (v: boolean) => {
                try { await setRequired.mutateAsync({ required: v }); await atualizar(); toast.success(v ? 'Exigência ligada.' : 'Exigência desligada.'); }
                catch (err) { erro(err); }
              }}
            />
          }
        />
        {!ativo && <p className="px-4 py-3 text-xs text-slate-500">Ative a sua dupla verificação primeiro: só depois dá para exigir dos outros administradores.</p>}
      </Panel>
    </Page>
  );
}
