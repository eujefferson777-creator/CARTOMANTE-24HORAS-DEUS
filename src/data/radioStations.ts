export type RadioTradition =
  | 'Todas'
  | 'Magia & Oráculo'
  | 'Mantras'
  | 'Candomblé'
  | 'Umbanda'
  | 'Espiritismo'
  | 'Cristianismo'
  | 'Outras Religiões';

export type SacredSoundProfile =
  | 'mantra'
  | 'organ'
  | 'atabaque'
  | 'piano'
  | 'sufi'
  | 'niggun'
  | 'flute'
  | 'solfeggio';

export interface RadioStation {
  id: string;
  name: string;
  tradition: Exclude<RadioTradition, 'Todas'>;
  traditionDetail: string;
  subtitle: string;
  frequencyLabel: string;
  baseHz: number;
  binauralBeatHz?: number;
  chordRatios: number[];
  pulseIntervalMs: number;
  soundProfile: SacredSoundProfile;
  mantraTitle: string;
  mantraOriginal?: string;
  mantraText: string;
  mantraMeaning: string;
  streamUrl?: string;
  fallbackStreamUrl?: string;
  imageUrl?: string;
  isCustom?: boolean;
  createdByEmail?: string;
}

export const RADIO_TRADITIONS: RadioTradition[] = [
  'Todas',
  'Magia & Oráculo',
  'Umbanda',
  'Candomblé',
  'Espiritismo',
  'Cristianismo',
  'Mantras',
  'Outras Religiões',
];

export function normalizeRadioTradition(raw: unknown): Exclude<RadioTradition, 'Todas'> {
  const value = typeof raw === 'string' ? raw.trim() : '';
  switch (value) {
    case 'Magia & Oráculo':
    case 'Magia e Oráculo':
    case 'Wicca & Bruxaria':
    case 'Wicca':
    case 'Bruxaria':
      return 'Magia & Oráculo';
    case 'Mantras':
    case 'Mantras & Oriente':
      return 'Mantras';
    case 'Candomblé':
      return 'Candomblé';
    case 'Umbanda':
    case 'Umbanda & Candomblé':
      return 'Umbanda';
    case 'Espiritismo':
      return 'Espiritismo';
    case 'Cristianismo':
      return 'Cristianismo';
    case 'Outras Religiões':
    case 'Judaísmo & Sufismo':
    case 'Xamanismo & Natureza':
    case 'Frequências de Cura':
      return 'Outras Religiões';
    default:
      return 'Outras Religiões';
  }
}

export const CURATED_RADIO_STATIONS: RadioStation[] = [
  // --- MAGIA & ORÁCULO ---
  {
    id: 'magia-oraculo-templo-lunar',
    name: 'Templo do Oráculo — Tarot & Intuição Lunar',
    tradition: 'Magia & Oráculo',
    traditionDetail: 'Magia & Oráculo · Tarot & Runas',
    subtitle: 'Flauta suave, sinos cristalinos e harmonia contemplativa para tiragens de Tarot e Baralho Cigano',
    frequencyLabel: '432 Hz · Clareza Oracular',
    baseHz: 110,
    binauralBeatHz: 4,
    chordRatios: [1, 1.25, 1.5, 2],
    pulseIntervalMs: 3200,
    soundProfile: 'flute',
    mantraTitle: 'Sintonização para Abertura de Oráculos e Clareza',
    mantraOriginal: 'Luz, Intuição, Verdade e Serenidade',
    mantraText:
      'Invocamos a clareza da mente tranquila, a sabedoria dos arcanos e a proteção espiritual para cada consulta. Que as cartas revelem caminhos de paz, lucidez e equilíbrio.',
    mantraMeaning:
      'Sintonização contínua de Magia e Oráculo para preparação de leituras de Tarot, Baralho Cigano e Runas.',
  },
  {
    id: 'magia-oraculo-cristais-velas',
    name: 'Altar de Luz — Cristais, Velas & Magia Interior',
    tradition: 'Magia & Oráculo',
    traditionDetail: 'Magia & Oráculo · Cristais & Velas',
    subtitle: 'Tigelas ressonantes e frequências harmônicas para meditação com cristais e acendimento de velas',
    frequencyLabel: '528 Hz · Luz & Proteção',
    baseHz: 132,
    binauralBeatHz: 6,
    chordRatios: [1, 1.2, 1.5, 1.8],
    pulseIntervalMs: 3400,
    soundProfile: 'solfeggio',
    mantraTitle: 'Consagração do Espaço Sagrado e das Velas',
    mantraOriginal: 'Harmonia, Proteção e Energia Luminosa',
    mantraText:
      'Que a chama da vela ilumine os pensamentos, os cristais guardem a serenidade do lar e a magia do bem fortaleça cada passo com proteção e esperança.',
    mantraMeaning:
      'Frequência contemplativa de Magia e Oráculo para alinhamento energético, foco intuitivo e proteção.',
  },
  {
    id: 'magia-oraculo-harmonia-religioes',
    name: 'Santuário da Paz — Oráculo & Todas as Tradições',
    tradition: 'Magia & Oráculo',
    traditionDetail: 'Magia & Oráculo · Diálogo Inter-Religioso',
    subtitle: 'Paisagem sonora sagrada unindo o caminho oracular ao respeito por todas as fés e religiões',
    frequencyLabel: '639 Hz · União Sagrada',
    baseHz: 108,
    chordRatios: [1, 1.333, 1.5, 2],
    pulseIntervalMs: 3800,
    soundProfile: 'mantra',
    mantraTitle: 'Prece de Harmonia Entre Todas as Religiões',
    mantraOriginal: 'Paz · Axé · Namastê · Shalom · Amém',
    mantraText:
      'Muitos caminhos sob o mesmo céu estrelado. Honramos a luz dos oráculos, os Orixás, os Guias, os Mestres, os Anjos e a sabedoria espiritual de todos os povos em fraternidade e respeito.',
    mantraMeaning:
      'Canal inter-religioso que celebra a convivência luminosa entre Magia, Oráculo e todas as expressões de fé.',
  },

  // --- UMBANDA (Rádios Reais Ao Vivo 24h) ---
  {
    id: 'radio-axe-macumba',
    name: 'Rádio Axé Macumba — Pontos & Terreiro',
    tradition: 'Umbanda',
    traditionDetail: 'Umbanda & Axé · Transmissão 24h',
    subtitle: 'Rádio ao vivo com pontos cantados, curimba, atabaques e axé 24 horas',
    frequencyLabel: 'Rádio Ao Vivo · Axé 24h',
    baseHz: 110,
    chordRatios: [1, 1.25, 1.5, 2],
    pulseIntervalMs: 1600,
    soundProfile: 'atabaque',
    streamUrl: 'https://stream.zeno.fm/hg8i8geyod6uv',
    fallbackStreamUrl: 'https://stream.zeno.fm/0c7hk9g16qzuv',
    mantraTitle: 'Saudação de Terreiro & Abertura de Gira',
    mantraOriginal: 'Saravá Umbanda · Epa Babá · Laroyê',
    mantraText:
      'Com licença de Pai Oxalá e de todos os Orixás e Guias de Luz, pedimos firmeza, proteção no terreiro, caminhos abertos e muita paz no coração.',
    mantraMeaning:
      'Transmissão real 24h dedicada à cultura umbandista, pontos de terreiro e louvação aos guias.',
  },
  {
    id: 'radio-pontos-de-umbanda',
    name: 'Rádio Pontos de Umbanda — Curimba',
    tradition: 'Umbanda',
    traditionDetail: 'Umbanda Sagrada · Pontos Cantados',
    subtitle: 'Pontos tradicionais de Oxalá, Ogum, Caboclos, Pretos-Velhos e Guardiões',
    frequencyLabel: 'Rádio Ao Vivo · MP3',
    baseHz: 116.54,
    chordRatios: [1, 1.333, 1.5, 2],
    pulseIntervalMs: 1600,
    soundProfile: 'atabaque',
    streamUrl: 'https://stream.zeno.fm/0c7hk9g16qzuv',
    fallbackStreamUrl: 'https://stream.zeno.fm/yhxd08ddc3quv',
    mantraTitle: 'Prece aos Guias e Protetores da Umbanda',
    mantraOriginal: 'Ogunhê · Okê Caboclo · Adorei as Almas',
    mantraText:
      'Que a força dos Caboclos, a sabedoria dos Pretos-Velhos e a guarda fiel de nossos protetores iluminem cada passo da nossa caminhada.',
    mantraMeaning:
      'Programação contínua com pontos cantados tradicionais de Umbanda ao vivo.',
  },
  {
    id: 'radio-umbandista-24h',
    name: 'Rádio Umbandista — Fundamentos & Pontos',
    tradition: 'Umbanda',
    traditionDetail: 'Umbanda · Estudo & Louvor',
    subtitle: 'Rádio comunitária com pontos cantados, reflexões e doutrina de Umbanda',
    frequencyLabel: 'Rádio Ao Vivo · 24h',
    baseHz: 108,
    chordRatios: [1, 1.2, 1.5, 2],
    pulseIntervalMs: 1700,
    soundProfile: 'atabaque',
    streamUrl: 'https://stream.zeno.fm/yhxd08ddc3quv',
    fallbackStreamUrl: 'https://stream.zeno.fm/0c7hk9g16qzuv',
    mantraTitle: 'Oração de Caridade e Luz na Umbanda',
    mantraOriginal: 'Paz, Amor e Caridade · Saravá',
    mantraText:
      'Oxalá nos guie na caridade verdadeira, na humildade do espírito e na firmeza da fé que transforma dificuldades em luz.',
    mantraMeaning:
      'Transmissão ao vivo voltada ao estudo, pontos de luz e acolhimento umbandista.',
  },

  // --- CANDOMBLÉ (Separado da Umbanda · Rádios Reais Ao Vivo 24h) ---
  {
    id: 'radio-candomble-brasil',
    name: 'Rádio Candomblé Brasil — Orixás & Toques',
    tradition: 'Candomblé',
    traditionDetail: 'Candomblé · Cantigas & Atabaques',
    subtitle: 'Cantigas sagradas de Candomblé, toques de atabaque e cultura dos Orixás ao vivo',
    frequencyLabel: 'Rádio Ao Vivo · Ketu / Angola',
    baseHz: 123.47,
    chordRatios: [1, 1.2, 1.5, 2],
    pulseIntervalMs: 1550,
    soundProfile: 'atabaque',
    streamUrl: 'https://stream.zeno.fm/4g0fa9d4238uv',
    fallbackStreamUrl: 'https://stream.zeno.fm/xsf314fr87zuv',
    mantraTitle: 'Saudação aos Orixás e ao Asé do Ilê',
    mantraOriginal: 'Motumbá · Kolofé · Mukuiu',
    mantraText:
      'Pedimos agô aos mais velhos e bênção aos Orixás: que o axé da vida, a saúde do Orí e a proteção ancestral permaneçam firmes em nossos caminhos.',
    mantraMeaning:
      'Rádio brasileira ao vivo dedicada exclusivamente às tradições, cantigas e toques do Candomblé.',
  },
  {
    id: 'radio-voz-do-candomble',
    name: 'A Voz do Candomblé — Axé & Cantigas',
    tradition: 'Candomblé',
    traditionDetail: 'Candomblé · Tradição Ancestral',
    subtitle: 'Xirê, louvações aos Orixás e cantigas tradicionais ao vivo',
    frequencyLabel: 'Rádio Ao Vivo · Xirê 24h',
    baseHz: 132,
    chordRatios: [1, 1.25, 1.5, 2],
    pulseIntervalMs: 1600,
    soundProfile: 'atabaque',
    streamUrl: 'https://stream.zeno.fm/s5fwp1a7nf9uv',
    fallbackStreamUrl: 'https://stream.zeno.fm/1r15bnmav33uv',
    mantraTitle: 'Reza a Yemojá, Oxum e Xangô (Odoyá · Ora Yê Yê Ô)',
    mantraOriginal: 'Odoyá Yemojá · Ora Yê Yê Ô Òṣun · Kaô Kabecilê',
    mantraText:
      'Que as águas de Iemanjá e Oxum lavem toda negatividade e que a justiça serena de Xangô sustente nossa casa com verdade e prosperidade.',
    mantraMeaning:
      'Transmissão ao vivo celebrando as nações e cantigas sagradas do Candomblé.',
  },
  {
    id: 'web-radio-nosso-axe',
    name: 'Web Rádio Nosso Axé — Batuques & Candomblé',
    tradition: 'Candomblé',
    traditionDetail: 'Candomblé · Ijexá & Batuque',
    subtitle: 'Batuques sagrados, toques de Ijexá e louvação contínua aos Orixás',
    frequencyLabel: 'Rádio Ao Vivo · Ijexá',
    baseHz: 110,
    chordRatios: [1, 1.333, 1.5, 2],
    pulseIntervalMs: 1500,
    soundProfile: 'atabaque',
    streamUrl: 'https://stream.zeno.fm/1r15bnmav33uv',
    fallbackStreamUrl: 'https://stream.zeno.fm/6bmm74srp18uv',
    mantraTitle: 'Firmeza do Orí e Bênção Ancestral',
    mantraOriginal: 'Axé · Asé O',
    mantraText:
      'Que cada som do Rum, Rumpi e Lê desperte alegria, equilíbrio no Orí e força espiritual para vencer qualquer demanda.',
    mantraMeaning:
      'Programação contínua de Candomblé com batuques e cantos de raiz.',
  },
  {
    id: 'orixa-webradio',
    name: 'Orixá WebRadio — Candomblé Online',
    tradition: 'Candomblé',
    traditionDetail: 'Candomblé · Culto aos Orixás',
    subtitle: 'Emissora online 24 horas com cantigas de Orixás e mensagens de axé',
    frequencyLabel: 'Rádio Ao Vivo · 24h',
    baseHz: 120,
    chordRatios: [1, 1.25, 1.5, 2],
    pulseIntervalMs: 1600,
    soundProfile: 'atabaque',
    streamUrl: 'https://stream.zeno.fm/6bmm74srp18uv',
    fallbackStreamUrl: 'https://stream.zeno.fm/xsf314fr87zuv',
    mantraTitle: 'Louvação à Força da Natureza e dos Orixás',
    mantraOriginal: 'Eparrei Oyá · Okê Arô · Atotô',
    mantraText:
      'Saudamos os ventos de Oyá, as matas de Oxóssi e a cura de Obaluaê para que haja saúde, clareza e proteção em todos os lares.',
    mantraMeaning:
      'Canal ao vivo dedicado ao Candomblé e à ancestralidade afro-brasileira.',
  },

  // --- ESPIRITISMO (Rádios Espíritas Reais Ao Vivo) ---
  {
    id: 'web-radio-fraternidade',
    name: 'Web Rádio Fraternidade — Espírita 24h',
    tradition: 'Espiritismo',
    traditionDetail: 'Espiritismo Kardecista · Brasil',
    subtitle: 'Palestras, Evangelho no Lar, músicas espíritas e mensagens consoladoras ao vivo',
    frequencyLabel: 'Rádio Ao Vivo · Espírita',
    baseHz: 132,
    chordRatios: [1, 1.25, 1.5, 1.875],
    pulseIntervalMs: 3600,
    soundProfile: 'piano',
    streamUrl: 'https://paineldj5.com.br:2100/stream?type=.mp3',
    fallbackStreamUrl: 'https://s36.maxcast.com.br:8265/live',
    mantraTitle: 'Prece de Cáritas — Amor, Luz e Perdão',
    mantraText:
      'Deus nosso Pai, que sois todo poder e bondade, dai força àquele que passa pela provação, dai luz àquele que procura a verdade, e ponde no coração do homem a compaixão e a caridade.',
    mantraMeaning:
      'Uma das maiores web rádios espíritas do Brasil, com programação doutrinária e musical 24 horas.',
  },
  {
    id: 'radio-espirita-luz-amanha',
    name: 'Rádio Espírita Luz do Amanhã',
    tradition: 'Espiritismo',
    traditionDetail: 'Espiritismo · Estudo & Consolo',
    subtitle: 'Reflexões do Evangelho, preces e harmonia espiritual ao vivo',
    frequencyLabel: 'Rádio Ao Vivo · 24h',
    baseHz: 108,
    chordRatios: [1, 1.25, 1.5, 2],
    pulseIntervalMs: 3800,
    soundProfile: 'piano',
    streamUrl: 'https://servidor39.brlogic.com:7146/live',
    fallbackStreamUrl: 'https://paineldj5.com.br:2100/stream?type=.mp3',
    mantraTitle: 'Prece do Evangelho no Lar e Passe Espiritual',
    mantraText:
      'Mestres e mentores de luz, envolvei este ambiente com fluidos de saúde, mansidão e discernimento. Que cada pensamento se eleve ao bem e à fraternidade.',
    mantraMeaning:
      'Emissora espírita ao vivo com mensagens de esperança e espiritualidade cristã.',
  },
  {
    id: 'webradio-espiritismo-net',
    name: 'Webrádio Espiritismo.net — Doutrina & Música',
    tradition: 'Espiritismo',
    traditionDetail: 'Espiritismo · Kardecismo 24h',
    subtitle: 'Canções elevadas, estudos de Allan Kardec e psicografias comentadas ao vivo',
    frequencyLabel: 'Rádio Ao Vivo · MP3',
    baseHz: 146.83,
    chordRatios: [1, 1.25, 1.5, 2],
    pulseIntervalMs: 3700,
    soundProfile: 'piano',
    streamUrl: 'https://s36.maxcast.com.br:8265/live',
    fallbackStreamUrl: 'https://servidor39.brlogic.com:7146/live',
    mantraTitle: 'Oração de São Francisco — Reforma Íntima',
    mantraText:
      'Senhor, fazei-me instrumento de vossa paz. Onde houver ódio, que eu leve o amor; onde houver ofensa, que eu leve o perdão; onde houver tristeza, que eu leve a alegria.',
    mantraMeaning:
      'Programação espírita brasileira contínua para estudo e paz no lar.',
  },

  // --- CRISTIANISMO (Rádios Católicas e Evangélicas Reais Ao Vivo) ---
  {
    id: 'radio-cancao-nova',
    name: 'Rádio Canção Nova — Católica 24h',
    tradition: 'Cristianismo',
    traditionDetail: 'Catolicismo · Brasil Ao Vivo',
    subtitle: 'Orações, terços, louvores católicos e palavras de fé em transmissão real 24h',
    frequencyLabel: 'Rádio Ao Vivo · Católica',
    baseHz: 130.81,
    chordRatios: [1, 1.25, 1.5, 2],
    pulseIntervalMs: 4200,
    soundProfile: 'organ',
    streamUrl: 'https://cloud1.cdnseguro.com:20038/stream',
    fallbackStreamUrl: 'https://hts10.brascast.com:13728/live',
    mantraTitle: 'Oração de Entrega, Consolo e Amparo',
    mantraOriginal: 'Ave Maria · Salve Regina',
    mantraText:
      'Ave Maria, cheia de graça, o Senhor é convosco. Derramai paz sobre este lar, serenidade sobre os aflitos e proteção em cada passo da nossa jornada. Amém.',
    mantraMeaning:
      'Transmissão real ao vivo da Rádio Canção Nova para momentos de oração e devoção.',
  },
  {
    id: 'radio-catedral-fm',
    name: 'Rádio Catedral FM 106.7 — Oração & Fé',
    tradition: 'Cristianismo',
    traditionDetail: 'Arquidiocese · Católica Ao Vivo',
    subtitle: 'Programação católica ao vivo com músicas sacras, missas e mensagens de paz',
    frequencyLabel: 'Rádio Ao Vivo · 106.7 FM',
    baseHz: 146.83,
    chordRatios: [1, 1.25, 1.5, 1.875],
    pulseIntervalMs: 3600,
    soundProfile: 'organ',
    streamUrl: 'https://hts10.brascast.com:13728/live',
    fallbackStreamUrl: 'https://cloud1.cdnseguro.com:20038/stream',
    mantraTitle: 'Salmo 23 & Salmo 91 — Confiança no Altíssimo',
    mantraText:
      'O Senhor é o meu pastor, nada me faltará. Ainda que eu atravesse vales sombrios, Tua luz me conduz às águas tranquilas e me guarda sob Suas asas de paz.',
    mantraMeaning:
      'Transmissão FM ao vivo com conteúdo cristão, espiritualidade e esperança.',
  },
  {
    id: 'radio-amigos-de-cristo-gospel',
    name: 'Amigos de Cristo Web Rádio — Gospel',
    tradition: 'Cristianismo',
    traditionDetail: 'Evangélica & Adoração 24h',
    subtitle: 'Louvores evangélicos, hinos de adoração e palavras de fé ao vivo',
    frequencyLabel: 'Rádio Ao Vivo · Gospel',
    baseHz: 164.81,
    chordRatios: [1, 1.25, 1.5, 2],
    pulseIntervalMs: 3800,
    soundProfile: 'organ',
    streamUrl: 'https://server06.srvsh.com.br:6856/stream',
    fallbackStreamUrl: 'https://cloud1.cdnseguro.com:20038/stream',
    mantraTitle: 'Oração da Vigília e Gratidão',
    mantraText:
      'Pai de infinita bondade, aquieta o nosso espírito nesta hora. Renova as forças, cura as feridas invisíveis e concede sabedoria para cada decisão. Em nome da paz, amém.',
    mantraMeaning:
      'Rádio gospel ao vivo com louvor contínuo e mensagens edificantes.',
  },

  // --- MANTRAS (Rádios Reais de Mantras & Oriente + Meditação) ---
  {
    id: 'mahakatha-mantra-radio',
    name: 'Mahakatha Radio — Mantras Sagrados 24h',
    tradition: 'Mantras',
    traditionDetail: 'Hinduísmo · Budismo · Sânscrito',
    subtitle: 'Rádio internacional ao vivo com mantras védicos, cantos em sânscrito e meditação',
    frequencyLabel: 'Rádio Ao Vivo · Mantras 24h',
    baseHz: 108,
    binauralBeatHz: 4,
    chordRatios: [1, 1.5, 2, 2.5],
    pulseIntervalMs: 4200,
    soundProfile: 'mantra',
    streamUrl: 'https://mahakatharadio.com/api/station/live.mp3',
    fallbackStreamUrl: 'https://stream-153.zeno.fm/3iueyfnlrzjuv',
    mantraTitle: 'Om Mani Padme Hum & Gayatri Mantra',
    mantraOriginal: 'ॐ मणि पद्मे हूँ · ॐ भूर्भुवः स्वः',
    mantraText:
      'Om Mani Padme Hum. Que a joia luminosa da compaixão e a luz védica iluminem nossos pensamentos, dissolvendo aflições e despertando serenidade.',
    mantraMeaning:
      'Rádio ao vivo com mantras cantados e instrumentais contemplativos da tradição oriental.',
  },
  {
    id: 'ananda-marga-kiirtan',
    name: 'Ananda Marga Kiirtan — Devoção & Yoga',
    tradition: 'Mantras',
    traditionDetail: 'Yoga · Kiirtan & Bhakti',
    subtitle: 'Cânticos devocionais ao vivo de Kiirtan e mantras para meditação profunda',
    frequencyLabel: 'Rádio Ao Vivo · Kiirtan',
    baseHz: 132,
    chordRatios: [1, 1.25, 1.5, 2],
    pulseIntervalMs: 3600,
    soundProfile: 'mantra',
    streamUrl: 'https://stream-153.zeno.fm/3iueyfnlrzjuv',
    fallbackStreamUrl: 'https://mahakatharadio.com/api/station/live.mp3',
    mantraTitle: 'Panchakshara & Maha Mantra da Paz',
    mantraOriginal: 'ॐ नमः शिवाय · Baba Nam Kevalam',
    mantraText:
      'Om Namah Shivaya. Saúdo a presença divina que habita em meu ser e transforma cada respiração em devoção, silêncio e amor incondicional.',
    mantraMeaning:
      'Transmissão ao vivo de cânticos Kiirtan e mantras yogues para elevar a energia.',
  },
  {
    id: 'om-tibetan-bowls-santuary',
    name: 'Tigelas Tibetanas & 432 Hz — Meditação',
    tradition: 'Mantras',
    traditionDetail: 'Budismo Tibetano · Som Puro',
    subtitle: 'Tigelas tibetanas contínuas e sinos de templo para leitura ou silêncio interior',
    frequencyLabel: '432 Hz · Som do Santuário',
    baseHz: 108,
    binauralBeatHz: 4,
    chordRatios: [1, 1.5, 2, 2.5],
    pulseIntervalMs: 4200,
    soundProfile: 'mantra',
    mantraTitle: 'Mantra de Avalokiteshvara (Compaixão Infinita)',
    mantraOriginal: 'ॐ मणि पद्मे हूँ · Om Mani Padme Hum',
    mantraText:
      'Om Mani Padme Hum. Que a paz silenciosa preencha a mente e traga clareza espiritual para todas as decisões de hoje.',
    mantraMeaning:
      'Canal sonoro puro sem locução para meditação guiada ou concentração durante o Tarot.',
  },

  // --- OUTRAS RELIGIÕES (Judaísmo, Islamismo/Sufismo, Xamanismo & Cura) ---
  {
    id: 'chabad-jewish-music',
    name: 'Chabad Radio — Música Judaica & Niggun',
    tradition: 'Outras Religiões',
    traditionDetail: 'Judaísmo & Mística Cabalística',
    subtitle: 'Melodias judaicas tradicionais, niggunim e canções sagradas ao vivo 24h',
    frequencyLabel: 'Rádio Ao Vivo · Judaísmo',
    baseHz: 132,
    chordRatios: [1, 1.2, 1.5, 1.75],
    pulseIntervalMs: 3900,
    soundProfile: 'niggun',
    streamUrl: 'https://stream.radio.co/sdfd68a101/listen',
    fallbackStreamUrl: 'https://streaming.positivity.radio/pr/healing/icecast.audio',
    mantraTitle: 'Bênção de Paz e Proteção (Shalom Aleichem)',
    mantraOriginal: 'שְׁמַע יִשְׂרָאֵל · שָׁלוֹם עֲלֵיכֶם',
    mantraText:
      'Paz esteja convosco, anjos de paz e luz do Altíssimo. Que a plenitude do amor divino abençoe nosso repouso, nossa casa e todos os caminhos sob o céu.',
    mantraMeaning:
      'Rádio ao vivo com músicas e melodias espirituais da tradição judaica e cabalística.',
  },
  {
    id: 'sufi-quran-recitation',
    name: 'Recitação Sagrada & Sufismo — Paz Interior',
    tradition: 'Outras Religiões',
    traditionDetail: 'Islamismo Contemplativo · Sufismo',
    subtitle: 'Recitação melódica contemplativa ao vivo para serenidade e lembrança do Divino',
    frequencyLabel: 'Rádio Ao Vivo · Islamismo / Sufi',
    baseHz: 110,
    chordRatios: [1, 1.333, 1.5, 2],
    pulseIntervalMs: 3600,
    soundProfile: 'sufi',
    streamUrl: 'https://serverkw.quran-uni.com:8042/;',
    fallbackStreamUrl: 'https://streaming.positivity.radio/pr/healing/icecast.audio',
    mantraTitle: 'Dhikr da Presença e Misericórdia (Bismillah)',
    mantraOriginal: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيم · Ya Salaam',
    mantraText:
      'Em nome do Clemente, do Misericordioso. Ó Fonte de Paz (Ya Salaam), acalma os ventos da mente e faz do coração um espelho silencioso da Tua misericórdia.',
    mantraMeaning:
      'Transmissão ao vivo dedicada à espiritualidade islâmica e contemplação sufi.',
  },
  {
    id: 'positively-healing-radio',
    name: 'Positively Healing — Cura & Espiritualidade',
    tradition: 'Outras Religiões',
    traditionDetail: 'Espiritualidade Universal · Terapia Sonora',
    subtitle: 'Rádio internacional ao vivo focada em cura emocional, equilíbrio e serenidade',
    frequencyLabel: 'Rádio Ao Vivo · Cura 24h',
    baseHz: 132,
    binauralBeatHz: 4,
    chordRatios: [1, 1.5, 2, 4],
    pulseIntervalMs: 4200,
    soundProfile: 'solfeggio',
    streamUrl: 'https://streaming.positivity.radio/pr/healing/icecast.audio',
    fallbackStreamUrl: 'https://shamanu.live/stream',
    mantraTitle: 'Afirmação de Cura Emocional e Harmonia',
    mantraText:
      'Eu inspiro paz luminosa e expiro toda tensão antiga. Meu coração está seguro, aberto ao amor verdadeiro e alinhado à serenidade do universo.',
    mantraMeaning:
      'Rádio ao vivo com músicas suaves de cura energética para acompanhar consultas e descanso.',
  },
  {
    id: 'shamanu-radio-terra',
    name: 'Shamanu Radio — Xamanismo & Ritmos da Terra',
    tradition: 'Outras Religiões',
    traditionDetail: 'Xamanismo & Espiritualidade Orgânica',
    subtitle: 'Sonoridades orgânicas, tambores ancestrais e vibração da natureza ao vivo',
    frequencyLabel: 'Rádio Ao Vivo · Xamânica',
    baseHz: 108,
    chordRatios: [1, 1.2, 1.5, 1.8],
    pulseIntervalMs: 3100,
    soundProfile: 'flute',
    streamUrl: 'https://shamanu.live/stream',
    fallbackStreamUrl: 'https://streaming.positivity.radio/pr/healing/icecast.audio',
    mantraTitle: 'Prece das Quatro Direções e da Mãe Terra',
    mantraOriginal: 'Aho Mitakuye Oyasin · Todos Somos Parentes',
    mantraText:
      'Aho! Agradecemos ao Sol, à Lua, às Águas, aos Ventos e à Mãe Terra que nos sustenta. Que caminhemos em beleza, respeito e equilíbrio com toda a criação.',
    mantraMeaning:
      'Rádio ao vivo com atmosfera ancestral e orgânica de conexão com a natureza.',
  },
];
