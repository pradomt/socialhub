import { LegalPage } from "../legal";

export const metadata = { title: "Política de Privacidade · SocialHub" };

export default function Privacidade() {
  return (
    <LegalPage title="Política de Privacidade">
      <p>
        O SocialHub é uma ferramenta de uso pessoal. Esta política explica quais dados ele guarda das contas de redes sociais
        conectadas pelo próprio titular.
      </p>
      <h2>Dados coletados</h2>
      <ul className="list-disc space-y-1 pl-5">
        <li>Nome, foto e identificador das contas conectadas (Páginas do Facebook, Instagram, canal do YouTube, TikTok).</li>
        <li>Tokens de acesso fornecidos pelas redes, guardados criptografados.</li>
        <li>Textos, imagens e vídeos que você cria ou agenda no SocialHub.</li>
        <li>Métricas públicas e de desempenho das suas contas e publicações (seguidores, visualizações, curtidas, comentários).</li>
      </ul>
      <h2>Uso dos dados</h2>
      <p>
        Os dados são usados apenas para publicar o que você agendou e para mostrar o desempenho das suas contas. Nada é vendido,
        compartilhado com terceiros ou usado para publicidade.
      </p>
      <h2>Exclusão</h2>
      <p>
        Ao remover uma conta no SocialHub, os tokens e as métricas dela são apagados. Você também pode revogar o acesso nas
        configurações de cada rede social a qualquer momento.
      </p>
      <h2>Contato</h2>
      <p>Dúvidas sobre esta política podem ser enviadas ao titular do SocialHub pelo e-mail de contato informado no app de cada rede.</p>
    </LegalPage>
  );
}
