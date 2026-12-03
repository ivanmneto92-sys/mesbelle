// Texto integral do "Contrato de Locação de Artigos do Vestuário" da MesBelle,
// transcrito do modelo oficial em PDF (Contrato_Aluguel_Mes_Belle_Atualizado_Novo)
// com os campos variáveis interpolados. Fica assim disponível para todo lugar
// que gera um contrato (addContrato, addContratoFromNegocio, geração direta do
// lead, confirmação automática no Minha Venda), em vez do placeholder curto
// que existia antes.

import { supabase } from "@/integrations/supabase/client";

// Número sequencial do contrato (ex: MB-2610-003) — compartilhado por todo
// lugar que grava um contrato, pra nunca ter dois pontos do código gerando
// a mesma sequência numa corrida.
export async function gerarNumeroContrato(): Promise<string> {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const prefixo = `MB-${yy}${mm}-`;
  // Usa o maior número já emitido no mês (e não a contagem de contratos):
  // contar quebra quando um contrato é excluído, repetindo um número existente
  // e violando a unicidade de contratos.numero.
  const { data } = await supabase
    .from("contratos")
    .select("numero")
    .like("numero", `${prefixo}%`);
  const maior = (data ?? []).reduce((max, r) => {
    const n = parseInt(String(r.numero).slice(prefixo.length), 10);
    return Number.isFinite(n) && n > max ? n : max;
  }, 0);
  return `${prefixo}${String(maior + 1).padStart(3, "0")}`;
}

export interface DadosContrato {
  nomeLocataria: string;
  cpf: string;
  celular: string;
  email: string;
  produtoDescricao: string;
  valorLocacao: number;
  formaPagamento: string;
  observacoesPagamento?: string;
  dataEvento?: string; // YYYY-MM-DD
  // Define qual dos dois modelos de contrato é gerado. Sem informar, usa o
  // de Aluguel (peça pronta do acervo).
  tipoNegocio?: "aluguel" | "primeiro_aluguel";
}

const fmtBRL = (v: number) =>
  v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

const fmtDataEvento = (iso?: string) => {
  if (!iso) return "____/____/________";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
};

// Dois modelos de contrato, conforme os PDFs oficiais da Més Belle: Primeiro
// Aluguel (vestido sob medida, abaixo) e Aluguel (peça pronta, mais adiante).
const ABERTURA = `Por este instrumento particular, a MES BELLE LTDA, com sede na Alameda Oscar Niemayer 360, SALA(801), Nova Lima, CEP: 34006056, inscrita no CNPJ sob o nº 60.499.719/0001-40, Inscrição Estadual MG nº 005208425.00-48, doravante denominada LOCADORA, e a LOCATÁRIA abaixo identificada, firmam o presente Contrato de Locação de Vestido(s) e/ou Acessório(s) por Prazo Determinado ("Contrato de Locação"), obrigando-se por si e seus sucessores aos termos e condições a seguir estipulados para toda e qualquer locação de produtos disponibilizados na loja física. Ao assinar este contrato, a LOCATÁRIA afirma concordar em cumprir com os termos e condições do presente Contrato de Locação.`;

function trechosPrimeiroAluguel() {
  return {
    abertura: ABERTURA,
    rotuloEmail: "E-MAIL",
    objeto: `1.1. O presente contrato tem como objeto a locação do seu vestido sob medida por prazo certo e determinado de vestido(s) e/ou acessório(s) de propriedade única e exclusiva da LOCADORA, disponibilizado(s) e selecionados pela LOCATÁRIA de acordo com a disponibilidade dos Produtos ("Locação"). São eles:`,
    rotuloPagamento: "PAGAMENTO / OBSERVAÇÕES",
  };
}

export function gerarTermosContrato(d: DadosContrato): string {
  if (d.tipoNegocio !== "primeiro_aluguel") return gerarTermosAluguel(d);
  const m = trechosPrimeiroAluguel();
  return `CONTRATO DE LOCAÇÃO DE ARTIGOS DO VESTUÁRIO

${m.abertura}

NOME DA LOCATÁRIA: ${d.nomeLocataria}
CPF: ${d.cpf}
CELULAR: ${d.celular}
${m.rotuloEmail}: ${d.email}

Cláusula 1ª – Objeto
${m.objeto}

PRODUTO(S) / DESCRIÇÃO: ${d.produtoDescricao}
VALOR DA LOCAÇÃO: ${fmtBRL(d.valorLocacao)}
FORMA DE PAGAMENTO: ${d.formaPagamento}
${m.rotuloPagamento}: ${d.observacoesPagamento?.trim() || "—"}

Cláusula 2ª – Valor e Forma de Pagamento da Locação
2.1. O valor da primeira Locação é previamente informado à LOCATÁRIA no ato da contratação de acordo com o valor do primeiro aluguel do(s) Produto(s), o prazo da Locação, o local de entrega e a forma de devolução do(s) Produto(s), sendo de responsabilidade única e exclusiva da LOCATÁRIA a escolha do(s) Produto(s), o prazo de Locação, o local de entrega e a forma de devolução do(s) Produto(s) locado(s), cujo custo do respectivo frete de entrega e/ou devolução poderá ser acrescido ao valor da Locação.
2.2. Para efetivação da contratação da Locação pretendida, a LOCATÁRIA deverá realizar o pagamento do valor total da primeira Locação do(s) Produto(s), através de dinheiro, pix, transferência bancária, ou cartão de crédito e débito.

Cláusula 3ª – Prazo da Locação
3.1. O prazo para entrega será aquele escolhido pela LOCATÁRIA no ato da contratação, de acordo com as opções disponibilizadas pela LOCADORA. O vestido pode ser enviado até 5 dias úteis antes do evento, QUE ACONTECERÁ EM: ${fmtDataEvento(d.dataEvento)}
O valor do envio é de responsabilidade da LOCATÁRIA.

Cláusula 4ª – Entrega do(s) Produto(s) Locado(s)
4.1. O(s) Produto(s) locado(s) será(ão) entregue(s) pela LOCADORA à LOCATÁRIA limpo(s), pronto(s) para utilização, na data solicitada.
4.2. Nos aluguéis efetuados pelo site ou com entrega via Correios, é responsabilidade integral da LOCATÁRIA receber o(s) produto(s) locados, ficando ciente que caso o endereço de entrega não seja considerado seguro ou esteja sujeito a condições especiais de entrega de acordo com a definição dos Correios, poderá ocorrer atraso e eventuais taxas adicionais para efetivação da entrega, cujos eventuais custos adicionais serão cobrados e arcados pela LOCATÁRIA.
4.3. É responsabilidade integral da LOCATÁRIA buscar o(s) produto(s) locados na data acordada. Após a retirada dos produtos locados da loja, a LOCADORA não se responsabiliza por mais nenhuma alteração.
4.4. Caso a LOCATÁRIA deseje, é concedido o direito de até três provas presenciais na loja durante o processo de confecção. As datas das provas deverão ser acordadas com antecedência de acordo com a disponibilidade da locadora e da locatária.
4.5. Na eventual impossibilidade da entrega do(s) Produto(s) locado(s), o valor do aluguel será integralmente restituído à LOCATÁRIA.

Cláusula 5ª – Obrigações e Responsabilidades da LOCATÁRIA
5.1. A LOCATÁRIA deverá entrar em contato para enviar as medidas solicitadas para a confecção do vestido solicitado. A medida do salto deverá ser a mesma medida que será usada no evento e em caso de mudança desta, a LOCADORA NÃO se responsabiliza por novos ajustes ou alterações.
5.2. Após o envio, a LOCATÁRIA assume o compromisso e a responsabilidade pela guarda, cuidado e utilização com zelo do(s) Produto(s) locado(s), como se fosse(m) de sua propriedade, responsabilizando-se por eventual perda, destruição, manchas e/ou quaisquer danos que ocorram com o(s) Produto(s), além do desgaste natural decorrente da sua utilização normal, sendo expressamente proibido a LOCATÁRIA lavar o(s) Produto(s) locado(s), bem como utilizar pulseiras, bolsas e outros acessórios que possam danificar as peças.
5.3. Diante da responsabilidade assumida no item 5.1 acima, a LOCATÁRIA desde já concorda em reparar financeiramente todos e quaisquer danos eventualmente causados ao(s) Produto(s) da LOCADORA, sendo certo que na hipótese de dano irreparável, será devido e cobrado pela LOCADORA à LOCATÁRIA, o valor de dois alugueis do vestido locado.
5.4. Constatado o mau uso da peça, com sujeira excessiva ou defeitos na peça ainda passíveis de manutenção, poderá a LOCADORA cobrar da LOCATÁRIA um valor de manutenção extra pelo desgaste da peça no valor de R$80,00.

Cláusula 6ª – Devolução do(s) Produto(s) Locado(s)
6.1. A LOCATÁRIA se compromete e responsabiliza em realizar a devolução do(s) Produto(s) locado(s), da forma escolhida no ato da contratação da Locação, sob pena da incidência das multas estabelecidas na Cláusula 7ª abaixo.
6.2. A devolução do(s) Produto(s) locado(s) deverá ser feita da seguinte forma: (i) Devolução na Loja: a LOCATÁRIA deverá realizar a devolução do(s) Produto(s) locado(s), diretamente na loja da LOCADORA até às 19hs (dezenove horas) da data do término do prazo da Locação acordada na cláusula 1.1; (ii) Caso a devolução seja por envio, a locatária possui até dois dias úteis para efetuar o mesmo.
6.3. A devolução deverá ser feita na mesma capa e cabide que foram entregues. Em caso de aluguel de brincos e bolsas, é obrigatório a devolução das tarraxas e alças das bolsas. Caso não sejam devolvidos, será cobrada uma taxa no valor dos acessórios locados.

Cláusula 7ª – Atraso na Devolução do(s) Produto(s) Locado(s)
7.1. A LOCATÁRIA se compromete a informar imediatamente a LOCADORA, todo e qualquer possível atraso que possa ocorrer na devolução do(s) Produto(s) locado(s), via e-mail ou telefone, para que possa ser verificada a possibilidade de extensão da Locação.
7.2. O atraso na devolução do(s) Produto(s) locado(s) acarretará a cobrança pela LOCADORA de multa correspondente ao valor de R$100 (cem reais) por dia de atraso.
7.3. Fica estabelecido que caso o atraso na devolução do(s) Produto(s) locado(s) seja superior a 05 (cinco) dias, será devido pela LOCATÁRIA à LOCADORA o valor de dois alugueis referente a cada peça locada.

Cláusula 8ª – Cancelamento da Locação
Pelo recebimento de um voucher com crédito do valor integral da primeira locação, a LOCATÁRIA poderá realizar a solicitação de cancelamento da Locação, via e-mail, no prazo de até 45 (quarenta e cinco) dias úteis de antecedência da data solicitada para a entrega do(s) Produto(s) locado(s); nesta hipótese a LOCATÁRIA poderá receber um voucher com valor total da Locação cancelada, para utilização em uma nova Locação no prazo de até 12 (doze) meses da data de sua emissão. Não há ressarcimento em caso de cancelamento pela locatária por ser um vestido feito sob medida.

Cláusula 9ª – Alterações
9.1. Após a aprovação do modelo, será iniciada a confecção do mesmo. Qualquer alteração que modifique a modelagem ou aumente a quantidade de matéria prima poderá ser cobrada à parte. O desenho do bordado será passado pela aprovação da cliente antes de ser iniciado.

Cláusula 10ª – Ajustes
Durante as provas, a cliente poderá solicitar os ajustes que gostaria para melhor encaixe em seu corpo. Não são considerados ajustes quaisquer alterações que modifiquem a modelagem do vestido. Caso seja feita a contratação do serviço à distância, a locadora deve fazer o acompanhamento das medidas durante o processo.

Cláusula 11ª – Demais Disposições
11.1. Este Contrato, incluindo os Termos e Condições e a Política de Privacidade do Site, constitui o acordo integral entre as partes.
11.2. Se qualquer disposição deste Contrato for considerada ilegal, inválida ou em conflito com qualquer lei de qualquer autoridade que tenha jurisdição sobre o presente Contrato, a validade das demais disposições permanecerá em pleno vigor e efeito.
11.3. A responsabilidade da LOCADORA por eventual falha na entrega do(s) Produto(s) é limitada ao valor da Locação, razão pela qual a locadora não será responsável por eventuais danos diretos ou indiretos decorrentes da Locação objeto deste contrato, em qualquer hipótese.
11.4. Todas as cobranças decorrentes do presente Contrato estão sujeitas a protesto e a inclusão do nome do devedor nos cadastros dos órgãos de proteção ao crédito, sendo que os custos decorrentes de cobranças, incluindo, sem limitação, honorários advocatícios, serão de responsabilidade do devedor.
11.5. Em caso de violação de qualquer disposição deste Contrato, a LOCADORA reserva-se o direito de não realizar novas locações à LOCATÁRIA inadimplente, bem como o de alterar ou cancelar o presente Contrato a qualquer momento, a seu exclusivo critério.
11.6. As Partes elegem o Foro Central da Comarca de Belo Horizonte/MG como o competente para dirimir quaisquer dúvidas oriundas do presente contrato, com exclusão de qualquer outro, por mais privilegiado que possa ser.

ASSINATURA
Declaro que li e concordo com os termos deste contrato.`;
}

// Modelo de Aluguel (peça pronta do acervo), a partir do PDF "Contrato de
// Aluguel Ajustado e Reformulado": sem as cláusulas de confecção, com Prova
// Final, troca de produto e ajustes terceirizados. Dados da locadora e bloco
// de assinatura iguais aos do Primeiro Aluguel.
function gerarTermosAluguel(d: DadosContrato): string {
  return `CONTRATO DE LOCAÇÃO DE ARTIGOS DO VESTUÁRIO

${ABERTURA}

NOME DA LOCATÁRIA: ${d.nomeLocataria}
CPF: ${d.cpf}
CELULAR: ${d.celular}
E-MAIL: ${d.email}

Cláusula 1ª – Objeto
1.1. O presente contrato tem como objeto a locação por prazo certo e determinado de vestido(s) e/ou acessório(s) de propriedade única e exclusiva da LOCADORA, disponibilizado(s) e selecionados pela LOCATÁRIA, sendo eles:

PRODUTO(S) / DESCRIÇÃO: ${d.produtoDescricao}
VALOR DA LOCAÇÃO: ${fmtBRL(d.valorLocacao)}
FORMA DE PAGAMENTO: ${d.formaPagamento}
PAGAMENTO / OBSERVAÇÕES: ${d.observacoesPagamento?.trim() || "—"}

Cláusula 2ª – Valor e Forma de Pagamento da Locação
2.1. O valor da Locação é previamente informado à LOCATÁRIA no ato da contratação de acordo com (i) o valor do aluguel do(s) Produto(s), (ii) o prazo da Locação, (iii) o local de entrega e (iv) a forma de devolução do(s) Produto(s), sendo de responsabilidade única e exclusiva da LOCATÁRIA a escolha do(s) Produto(s), o prazo de Locação, o local de entrega e a forma de devolução do(s) Produto(s) locado(s), cujo custo do respectivo frete de entrega e/ou devolução poderá ser acrescido ao valor da Locação.
2.2. Para efetivação da contratação da Locação pretendida, a LOCATÁRIA deverá realizar o pagamento do valor total da Locação do(s) Produto(s), através de dinheiro, transferência bancária, ou cartão de crédito e débito.

Cláusula 3ª – Prazo da Locação
3.1. O prazo da Locação será aquele escolhido pela LOCATÁRIA no ato da contratação, de acordo com as opções disponibilizadas pela LOCADORA. O vestido pode ser buscado até dois dias úteis antes do evento, que acontecerá em: ${fmtDataEvento(d.dataEvento)}

Cláusula 4ª – Entrega do(s) Produto(s) Locado(s)
4.1. O(s) Produto(s) locado(s) será(ão) entregue(s) pela LOCADORA à LOCATÁRIA limpo(s), pronto(s) para utilização, na data solicitada. As peças são passíveis de prévios e pequenos desgastes de utilização, não cabendo nenhum ressarcimento ou desconto por leves defeitos pouco aparentes.
4.2. Nos aluguéis efetuados pelo site ou com entrega via Correios, é responsabilidade integral da LOCATÁRIA receber o(s) produto(s) locados, ficando ciente que caso o endereço de entrega não seja considerado seguro ou esteja sujeito a condições especiais de entrega de acordo com a definição dos Correios, poderá ocorrer atraso e eventuais taxas adicionais para efetivação da entrega, cujos eventuais custos adicionais serão cobrados e arcados pela LOCATÁRIA.
4.3. É responsabilidade integral da LOCATÁRIA buscar o(s) produto(s) locados na data acordada. Após a retirada dos produtos locados da loja, a LOCADORA não se responsabiliza por mais nenhuma alteração.
4.4. A Prova Final é obrigatória e deverá ser feita na data de entrega dos produtos locados. Caso não seja feita, a LOCADORA não se responsabiliza por falhas de ajustes.
4.5. Na eventual impossibilidade da entrega do(s) Produto(s) locado(s), o valor do aluguel será integralmente restituído à LOCATÁRIA.

Cláusula 5ª – Obrigações e Responsabilidades da LOCATÁRIA
5.1. A LOCATÁRIA deverá entrar em contato para agendar com a LOCADORA uma visita à loja para prova do produto e marcação dos seus ajustes. Os mesmos deverão ser feitos com a sandália que será utilizada na data do evento e, em caso de mudança desta, a LOCADORA NÃO se responsabiliza por novos ajustes ou alterações. A LOCADORA deverá informar se a peça estará disponível na data desejada pela LOCATÁRIA. O agendamento poderá ser feito, conforme disponibilidade da peça e de horários, de segunda-feira à sexta-feira de 10:00 às 16:30 e não poderá ser realizado aos sábados.
5.2. A Prova Final é obrigatória e deverá ser feita na data de entrega dos produtos locados. Caso não seja feita, a LOCADORA não se responsabiliza por falhas de ajustes e danos ocorridos em função destes.
5.3. Após o recebimento, a LOCATÁRIA assume o compromisso e a responsabilidade pela guarda, cuidado e utilização com zelo do(s) Produto(s) locado(s), como se fosse(m) de sua propriedade, responsabilizando-se por eventual perda, destruição, manchas e/ou quaisquer danos que ocorram com o(s) Produto(s), além do desgaste natural decorrente da sua utilização normal, sendo expressamente proibido a LOCATÁRIA lavar o(s) Produto(s) locado(s), bem como utilizar pulseiras, bolsas e outros acessórios que possam danificar as peças.
5.4. Diante da responsabilidade assumida no item 5.3 acima, a LOCATÁRIA desde já concorda em reparar financeiramente todos e quaisquer danos eventualmente causados ao(s) Produto(s) da LOCADORA, sendo certo que na hipótese de dano irreparável, será devido e cobrado pela LOCADORA à LOCATÁRIA, o valor de dois alugueis do vestido locado.
5.5. Constatado o mau uso da peça, com sujeira excessiva ou defeitos na peça ainda passíveis de manutenção, poderá a LOCADORA cobrar da LOCATÁRIA um valor de manutenção extra pelo desgaste da peça.

Cláusula 6ª – Devolução do(s) Produto(s) Locado(s)
6.1. A LOCATÁRIA se compromete e responsabiliza em realizar a devolução do(s) Produto(s) locado(s), da forma escolhida no ato da contratação da Locação, sob pena da incidência das multas estabelecidas na Cláusula 7ª abaixo.
6.2. A devolução do(s) Produto(s) locado(s) deverá ser feita da seguinte forma: Devolução na Loja: A LOCATÁRIA deverá realizar a devolução do(s) Produto(s) locado(s), diretamente na loja da LOCADORA até às 17hs da data do término do prazo da Locação acordada na cláusula 1.1.
6.3. A devolução deverá ser feita na mesma capa e cabide que foram entregues. Em caso de aluguel de brincos e bolsas, é obrigatório a devolução das tarraxas e alças das bolsas. Caso não sejam devolvidos, será cobrada uma taxa no valor dos acessórios locados. Em caso de não devolução da capa, cabide e caixas das bolsas de pedraria ou tiaras, será cobrado o valor de R$35,00 por caixa, R$25,00 por capa e R$10,00 por cabide.

Cláusula 7ª – Atraso na Devolução do(s) Produto(s) Locado(s)
7.1. A LOCATÁRIA se compromete a informar imediatamente a LOCADORA, todo e qualquer possível atraso que possa ocorrer na devolução do(s) Produto(s) locado(s), via e-mail ou telefone, para que possa ser verificada a possibilidade de extensão da Locação.
7.2. O atraso na devolução do(s) Produto(s) locado(s) acarretará a cobrança pela LOCADORA de multa correspondente ao valor de R$100 (cem reais) no primeiro dia de atraso por peça alugada e o valor proporcional a 02 (duas) diárias (metade do valor do aluguel por peça locada) da Locação realizada, por dia de atraso subsequente.
7.3. Fica estabelecido que caso o atraso na devolução do(s) Produto(s) locado(s) seja superior a 05 (cinco) dias, será devido pela LOCATÁRIA à LOCADORA o valor de dois alugueis referente a cada peça locada.

Cláusula 8ª – Cancelamento da Locação
Fica estabelecido que em caso de desistência por parte da LOCATÁRIA, o valor do contrato não será em hipótese alguma devolvido ou estornado. Nos casos em que a desistência ocorrer em até 30 dias antes da data do evento, a locatária ficará com um crédito no valor do contrato para utilizar em até 6 meses.

Cláusula 9ª – Troca de Produto(s)
9.1. A troca do(s) Produto(s) locado(s) poderá ser realizada uma única vez e somente se a solicitação de troca for realizada pela LOCATÁRIA via e-mail ou presencialmente para a mesma data locada anteriormente.
9.2. Na locação feita presencialmente, caso a LOCATÁRIA ainda não tenha tomado posse dos produtos, a LOCADORA permite que seja feita uma única troca, sem custos para a primeira, desde que feita em até 15 dias antes da data do início da locação (entrega dos produtos).
9.3. A diferença de valor entre os produtos será cobrada caso positiva e deixada como crédito na loja caso negativa.
9.4. Caso a troca seja solicitada entre 14 e 7 dias antes da entrega da peça, acarretará em multa de 30% (trinta por cento) do valor da primeira locação, bem como caso seja realizada mais de uma troca. No prazo inferior a 7 dias da entrega, não poderá ser feita nenhuma troca.
9.5. Após a marcação dos ajustes, mesmo que anterior a 15 dias da data de entrega dos produtos, não será permitida a troca. Caso necessária, será cobrada a multa de 30% (trinta por cento) em função da remarcação de ajustes.
9.6. Contratos fechados com menos de 15 dias não têm direito a troca.

Cláusula 10ª – Ajustes
Para garantir um serviço de qualidade e a manutenção dos vestidos, nossos ajustes são terceirizados. É cobrada uma taxa simbólica para cada ajuste realizado, seguindo uma tabela estabelecida pela responsável pelos mesmos: R$40,00 somente a barra ou R$50,00 quando envolve mais serviços. Os ajustes podem ser pagos até o dia agendado para a cliente fazer o ajuste.

Cláusula 11ª – Demais Disposições
11.1. Este Contrato, incluindo os Termos e Condições e a Política de Privacidade do Site, constitui o acordo integral entre as partes.
11.2. Se qualquer disposição deste Contrato for considerada ilegal, inválida ou em conflito com qualquer lei de qualquer autoridade que tenha jurisdição sobre o presente Contrato, a validade das demais disposições permanecerá em pleno vigor e efeito.
11.3. A responsabilidade da LOCADORA por eventual falha na entrega do(s) Produto(s) é limitada ao valor da Locação, razão pela qual a locadora não será responsável por eventuais danos diretos ou indiretos decorrentes da Locação objeto deste contrato, em qualquer hipótese.
11.4. Todas as cobranças decorrentes do presente Contrato estão sujeitas a protesto e a inclusão do nome do devedor nos cadastros dos órgãos de proteção ao crédito, sendo que os custos decorrentes de cobranças, incluindo, sem limitação, honorários advocatícios, serão de responsabilidade do devedor.
11.5. Em caso de violação de qualquer disposição deste Contrato, a LOCADORA reserva-se o direito de não realizar novas locações à LOCATÁRIA inadimplente, bem como o de alterar ou cancelar o presente Contrato a qualquer momento, a seu exclusivo critério.
11.6. As Partes elegem o Foro Central da Comarca de Belo Horizonte/MG como o competente para dirimir quaisquer dúvidas oriundas do presente contrato, com exclusão de qualquer outro, por mais privilegiado que possa ser.

ASSINATURA
Declaro que li e concordo com os termos deste contrato.`;
}
