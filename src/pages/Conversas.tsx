import { useSearchParams } from "react-router-dom";
import { SEO } from "@/components/SEO";
import { ConversasTab } from "@/components/whatsapp/ConversasTab";

// Página própria do WhatsApp do CRM: ocupa toda a área abaixo do cabeçalho (como o WhatsApp Web).
// As margens negativas cancelam o espaçamento do AppLayout; a altura desconta o cabeçalho global (4rem).
// "?lead=<id>" abre a conversa de um lead (botão "Conversar no CRM" do painel do cliente).
const Conversas = () => {
  const [params, setParams] = useSearchParams();
  return (
    <>
      <SEO title="Conversas — Més Belle" description="WhatsApp da loja dentro do CRM." path="/conversas" />
      <div className="-m-4 sm:-m-6 lg:-m-8 h-[calc(100dvh-4rem)] overflow-hidden">
        <ConversasTab abrirLeadId={params.get("lead")} onLeadAberto={() => setParams({}, { replace: true })} />
      </div>
    </>
  );
};

export default Conversas;
