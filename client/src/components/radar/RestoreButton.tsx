import { useState } from 'react';
import { TRPCClientError } from '@trpc/client';
import { Loader2, RotateCcw } from 'lucide-react';
import { toast } from 'sonner';
import { trpc } from '../../lib/trpc';
import { useAuth } from '../../_core/hooks/useAuth';
import { Button } from '../ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../ui/alert-dialog';
import { discardReasonLabel, type RadarDiscardReason, type RadarLeadActivity } from '../../../../shared/radar';

/**
 * Restaurar um descarte. Admin e gerente restauram os motivos comuns com um clique. "Pediu para não ser
 * contatado" (LGPD) só o admin restaura, e só depois de confirmar numa janela que mostra o motivo, quem
 * registrou e a observação. O e-mail descadastrado continua descadastrado.
 */
export function RestoreButton({
  cnpj,
  reason,
  byName,
  note,
  onRestored,
}: {
  cnpj: string;
  reason: RadarDiscardReason;
  byName: string;
  note: string | null;
  onRestored: (activity: RadarLeadActivity) => void;
}) {
  const { user } = useAuth();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const naoContatar = reason === 'nao_contatar';
  const isAdmin = user?.role === 'admin';
  const isStaff = isAdmin || user?.role === 'manager';

  const restoreMutation = trpc.prospectingRadar.restore.useMutation({
    onSuccess: (data) => {
      setConfirmOpen(false);
      onRestored(data);
    },
    onError: (err) => {
      if (err instanceof TRPCClientError && err.data?.code === 'FORBIDDEN') {
        toast.error(err.message || 'Você não pode restaurar esta empresa.');
        return;
      }
      toast.error(err.message ?? 'Erro ao restaurar');
    },
  });

  if (!isStaff) return null;
  if (naoContatar && !isAdmin) {
    return <span className="shrink-0 text-xs text-slate-500">Só o admin restaura</span>;
  }

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="shrink-0"
        disabled={restoreMutation.isPending}
        onClick={() => (naoContatar ? setConfirmOpen(true) : restoreMutation.mutate({ cnpj }))}
      >
        {restoreMutation.isPending ? <Loader2 size={13} className="animate-spin" /> : <RotateCcw size={13} />}
        Restaurar
      </Button>
      {naoContatar && (
        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Esta empresa pediu para não ser contatada</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-2 text-sm">
                  <p>
                    Motivo registrado por {byName}: <strong>{discardReasonLabel(reason)}</strong>
                    {note ? <> — “{note}”</> : null}
                  </p>
                  <p>
                    Restaurar devolve a empresa para a lista de todos os atendentes. O e-mail dela continua fora do
                    e-mail marketing. Só continue se você tem certeza de que o pedido foi desfeito pela própria empresa.
                  </p>
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Manter descartada</AlertDialogCancel>
              <AlertDialogAction
                onClick={(e) => {
                  e.preventDefault();
                  restoreMutation.mutate({ cnpj, confirmNaoContatar: true });
                }}
              >
                Restaurar mesmo assim
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}
    </>
  );
}
