# Dashboard de Iluminação — Sonoff iHost

Dashboard por cômodos para ligar/desligar a iluminação, rodando em Docker
dentro do próprio iHost e comandando os relés Zigbee pela eWeLink Cube
Open API v2 (rede local, sem nuvem).

## Instalar no iHost
1. iHost precisa de cartão microSD formatado (é onde o Docker guarda os add-ons).
2. Na tela do iHost: **Docker → Image**, busque `ghcr.io/fabriciohe1000/ihost-dashboard`
   (ou adicione o repositório personalizado) e baixe a imagem `latest`.
3. **Containers → Run**: rede **Host**, volume `/data` persistente, porta `8321`.
4. Abra `http://ihost.local:8321` (ou o IP do iHost + `:8321`) no celular/tablet.
5. Toque em **Configurar**: aperte o botão físico do iHost, toque em
   **Pegar token**, ligue cada botão ao relé/canal certo e salve.

A configuração (token + ligações) fica em `/data/config.json` no volume.

## Foto de cada cômodo (opcional)
Em **Configurar → Cômodos e botões**, cada cômodo tem **📸 Foto do cômodo**:
escolha a foto no celular e ela é reduzida e enviada na hora. A foto preenche
o cômodo **direto na planta** (com os pontos de luz tocáveis por cima) e
também aparece no cartão do cômodo (aba **Cômodos**), clareando conforme as
luzes acendem. Cômodos iguais (ex.: quartos/banheiros das crianças): envie a
mesma foto em cada um. Sem foto, o cômodo continua no cenário mobiliado.
As fotos ficam em `/data/photos/` **só dentro do iHost** — nunca entram no
código/imagem públicos. Dá para trocar ou remover na mesma tela.
