import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useWhatsappAcoes } from "@/hooks/useWhatsapp";
import { formatarCodigo, type ConexaoWhatsapp } from "@/lib/whatsapp";

interface Props {
  open: boolean;
  onClose: () => void;
  conexao: ConexaoWhatsapp | null | undefined;
}

export function ConectarWhatsappDialog({ open, onClose, conexao }: Props) {
  const acoes = useWhatsappAcoes();
  const [modo, setModo] = useState<"qr" | "codigo">("qr");
  const [telefone, setTelefone] = useState("");
  const [pedindo, setPedindo] = useState(false);
  const [codigo, setCodigo] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);

  const conectado = conexao?.conexao === "conectado";

  // Enquanto a janela está aberta, consulta o QR / código a cada 2 s (o conector os gera sozinho).
  useEffect(() => {
    if (!open || conectado) return;
    if (modo === "codigo" && !pedindo) return;
    const consultar = async () => {
      try {
        const r = await acoes.pareamento();
        setQr(r?.[0]?.qr ?? null);
        if (modo === "codigo" && r?.[0]?.codigo) setCodigo(r[0].codigo);
      } catch { /* tenta de novo no próximo ciclo */ }
    };
    void consultar();
    const id = setInterval(consultar, 2000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, conectado, modo, pedindo]);

  useEffect(() => {
    if (conectado && open) {
      toast.success("WhatsApp conectado!");
      fechar();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conectado]);

  const gerarCodigo = async () => {
    try {
      if (!conexao?.aceite_risco_em) await acoes.aceitarRisco();
      await acoes.pedirConexao(telefone);
      setCodigo(null);
      setPedindo(true);
      await acoes.atualizar();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar o código");
    }
  };

  const fechar = () => { setPedindo(false); setCodigo(null); setQr(null); setModo("qr"); onClose(); };

  return (
    <Dialog open={open} onOpenChange={(v) => !v && fechar()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Conectar o WhatsApp da loja</DialogTitle>
          <DialogDescription>
            O CRM vai funcionar como um aparelho conectado ao WhatsApp da loja (igual ao WhatsApp Web).
          </DialogDescription>
        </DialogHeader>

        {modo === "qr" ? (
          <div className="space-y-4 text-center">
            {qr ? (
              <div className="mx-auto w-fit rounded-md border bg-white p-3">
                <QRCodeSVG value={qr} size={220} />
              </div>
            ) : (
              <div className="py-10 flex flex-col items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin" />
                Gerando o QR code… (se demorar, confira se o conector está rodando)
              </div>
            )}
            <ol className="text-left text-sm text-muted-foreground list-decimal pl-5 space-y-1">
              <li>No celular, abra o WhatsApp da loja.</li>
              <li>Configurações → Aparelhos conectados → Conectar um aparelho.</li>
              <li>Aponte a câmera para o QR code acima.</li>
            </ol>
            <p className="text-xs text-muted-foreground">O QR se renova sozinho. Esta janela fecha quando conectar.</p>
            <div className="flex justify-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setModo("codigo")}>Conectar por código</Button>
              <Button variant="ghost" size="sm" onClick={fechar}>Cancelar</Button>
            </div>
          </div>
        ) : !pedindo ? (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="wa-tel">Número do WhatsApp da loja (com DDD)</Label>
              <Input id="wa-tel" inputMode="tel" placeholder="(11) 98888-7777" value={telefone}
                onChange={(e) => setTelefone(e.target.value)} />
            </div>
            <Button className="w-full" onClick={gerarCodigo} disabled={telefone.replace(/\D/g, "").length < 10}>
              Gerar código de conexão
            </Button>
            <Button variant="ghost" size="sm" className="w-full" onClick={() => setModo("qr")}>Voltar para o QR code</Button>
          </div>
        ) : (
          <div className="space-y-4 text-center">
            {codigo ? (
              <>
                <p className="font-mono text-3xl font-bold tracking-widest">{formatarCodigo(codigo)}</p>
                <ol className="text-left text-sm text-muted-foreground list-decimal pl-5 space-y-1">
                  <li>No celular, abra o WhatsApp da loja.</li>
                  <li>Configurações → Aparelhos conectados → Conectar um aparelho.</li>
                  <li>Toque em "Conectar com número de telefone" e digite o código acima.</li>
                </ol>
                <p className="text-xs text-muted-foreground">O código vale por alguns minutos. Esta janela fecha sozinha quando conectar.</p>
              </>
            ) : (
              <div className="py-6 flex flex-col items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin" />
                Gerando o código… (pode levar até 30 segundos)
              </div>
            )}
            <Button variant="ghost" size="sm" onClick={fechar}>Cancelar</Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
