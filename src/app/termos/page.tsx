import { LegalPage } from "../legal";

export const metadata = { title: "Termos de Uso · SocialHub" };

export default function Termos() {
  return (
    <LegalPage title="Termos de Uso">
      <p>
        O SocialHub é uma ferramenta de uso pessoal para planejar, agendar, publicar e acompanhar publicações nas redes sociais
        do próprio titular (Facebook, Instagram, YouTube e TikTok). Não é oferecido como serviço a terceiros.
      </p>
      <h2>Uso</h2>
      <p>
        Só o titular e as pessoas autorizadas por ele acessam o SocialHub. Cada pessoa é responsável pelo conteúdo que publica e
        deve seguir os termos e as regras de comunidade de cada rede social.
      </p>
      <h2>Contas conectadas</h2>
      <p>
        Ao conectar uma rede social, você autoriza o SocialHub a publicar o conteúdo que você criar ou agendar e a ler as
        métricas das suas contas. Você pode desconectar a qualquer momento, nas configurações do SocialHub ou da própria rede.
      </p>
      <h2>Garantias</h2>
      <p>
        O SocialHub é fornecido como está. Publicações podem falhar por limites ou mudanças das redes sociais. Nesses casos, o
        SocialHub mostra o erro e permite tentar de novo.
      </p>
    </LegalPage>
  );
}
