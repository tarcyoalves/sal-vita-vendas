// A cor da etiqueta vai numa variável (0.8.0): o fundo claro e o texto com contraste saem de ".etq" em estilo.css.
import type { CSSProperties } from 'react';

export const corEtq = (cor: string): CSSProperties => ({ '--cor': cor }) as CSSProperties;
