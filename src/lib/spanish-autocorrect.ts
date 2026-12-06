export const AUTOCORRECT_ENABLED_KEY = "misapuntesu_autocorrect_enabled";
export const AUTOCORRECT_IGNORED_KEY = "misapuntesu_autocorrect_ignored";
export const AUTOCORRECT_CHANGED_EVENT = "misapuntesu:autocorrect-changed";

const WORD_CHAR_REGEX = /[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]/;
const DELIMITER_REGEX = /^[\s.,;:!?)\]]$/;
const MAX_IGNORED_WORDS = 200;

/**
 * Palabras ambiguas cuyo significado cambia según tilde y contexto verbal/gramatical.
 * Nunca se autocorrigen de forma aislada; solo bajo contexto determinista explícito.
 */
const AMBIGUOUS_SKIP = new Set([
  "el",
  "tu",
  "mi",
  "si",
  "se",
  "te",
  "mas",
  "de",
  "aun",
  "solo",
  "esta",
  "estas",
  "este",
  "estes",
  "ese",
  "esa",
  "esos",
  "esas",
  "aquel",
  "como",
  "cuando",
  "donde",
  "que",
  "quien",
  "cual",
  "cuanto",
  "cuanta",
  "cuantos",
  "cuantas",
  "hacia",
  "seria",
  "sabia",
  "ira",
  "papa",
  "peso",
  "paso",
  "amo",
  "canto",
  "cambio",
  "estudio",
  "trabajo",
  "registro",
  "inicio",
  "animo",
  "deposito",
  "ejercito",
  "transito",
  "genero",
  "continua",
  "continuo",
  "interprete",
  "celebre",
  "arbitro",
  "bebe",
  "rio",
  "anos",
  "para",
]);

/**
 * Diccionario curado de palabras universitarias, de uso diario, con ñ y typos comunes
 * cuya corrección ortográfica es inequívoca fuera de ambigüedades verbales.
 */
const UNAMBIGUOUS_CORRECTIONS: Record<string, string> = {
  // Adverbios, conectores y palabras frecuentes
  tambien: "también",
  despues: "después",
  ademas: "además",
  asi: "así",
  aqui: "aquí",
  ahi: "ahí",
  alla: "allá",
  todavia: "todavía",
  quiza: "quizá",
  quizas: "quizás",
  jamas: "jamás",
  detras: "detrás",
  atras: "atrás",
  ningun: "ningún",
  algun: "algún",
  segun: "según",
  comun: "común",
  compas: "compás",
  interes: "interés",
  estrategica: "estratégica",
  estrategico: "estratégico",
  estrategicas: "estratégicas",
  estrategicos: "estratégicos",

  // Sustantivos y adjetivos académicos promovidos para autocorrección directa (reversibles con Backspace)
  linea: "línea",
  lineas: "líneas",
  area: "área",
  areas: "áreas",
  nucleo: "núcleo",
  nucleos: "núcleos",
  heroe: "héroe",
  heroes: "héroes",
  corazon: "corazón",
  razon: "razón",
  nacion: "nación",
  cancion: "canción",
  opinion: "opinión",
  union: "unión",
  reunion: "reunión",
  ingles: "inglés",
  frances: "francés",
  aleman: "alemán",
  japones: "japonés",
  portugues: "portugués",
  estres: "estrés",
  oceano: "océano",
  oceanos: "océanos",
  piramide: "pirámide",
  piramides: "pirámides",
  metafora: "metáfora",
  metaforas: "metáforas",
  sinonimo: "sinónimo",
  sinonimos: "sinónimos",
  antonimo: "antónimo",
  antonimos: "antónimos",
  atmosfera: "atmósfera",
  linguistica: "lingüística",
  linguistico: "lingüístico",
  bilingue: "bilingüe",
  verguenza: "vergüenza",
  antiguedad: "antigüedad",
  ambiguedad: "ambigüedad",
  pinguino: "pingüino",
  craneo: "cráneo",
  numero: "número",
  titulo: "título",
  capitulo: "capítulo",
  articulo: "artículo",
  modulo: "módulo",
  ultimo: "último",
  ultima: "última",
  proximo: "próximo",
  calculo: "cálculo",
  formula: "fórmula",
  termino: "término",
  limite: "límite",
  publico: "público",
  publica: "pública",
  publicos: "públicos",
  publicas: "públicas",
  practica: "práctica",
  practico: "práctico",
  tecnica: "técnica",
  tecnico: "técnico",
  diagnostico: "diagnóstico",
  catalogo: "catálogo",
  dialogo: "diálogo",
  monologo: "monólogo",
  prologo: "prólogo",
  epilogo: "epílogo",
  habito: "hábito",
  credito: "crédito",
  proposito: "propósito",
  medico: "médico",
  musico: "músico",
  valido: "válido",
  solido: "sólido",
  liquido: "líquido",
  critica: "crítica",
  critico: "crítico",
  periodos: "períodos",
  periodo: "período",
  regimen: "régimen",
  martir: "mártir",
  poster: "póster",
  tunel: "túnel",
  fenix: "fénix",
  torax: "tórax",
  climax: "clímax",
  album: "álbum",
  curriculum: "currículum",
  memorandum: "memorándum",
  ultimatum: "ultimátum",
  coordinacion: "coordinación",
  cooperacion: "cooperación",
  automatizacion: "automatización",
  desinformacion: "desinformación",
  correlacion: "correlación",
  argumentacion: "argumentación",
  organizacion: "organización",
  clasificacion: "clasificación",
  identificacion: "identificación",
  interpretacion: "interpretación",
  justificacion: "justificación",
  participacion: "participación",
  representacion: "representación",
  verificacion: "verificación",
  discusion: "discusión",
  revision: "revisión",
  automatica: "automática",
  automatico: "automático",
  sistematica: "sistemática",
  sistematico: "sistemático",
  empirica: "empírica",
  empirico: "empírico",
  hipotetica: "hipotética",
  hipotetico: "hipotético",
  sintetica: "sintética",
  sintetico: "sintético",
  analitica: "analítica",
  analitico: "analítico",
  poetico: "poético",
  poetica: "poética",
  atomico: "atómico",
  atomica: "atómica",
  domestico: "doméstico",
  domestica: "doméstica",
  elastico: "elástico",
  elastica: "elástica",

  // Adjetivos frecuentes siempre tildados
  facil: "fácil",
  faciles: "fáciles",
  dificil: "difícil",
  dificiles: "difíciles",
  util: "útil",
  utiles: "útiles",
  inutil: "inútil",
  inutiles: "inútiles",
  debil: "débil",
  debiles: "débiles",
  agil: "ágil",
  agiles: "ágiles",
  fragil: "frágil",
  fragiles: "frágiles",
  movil: "móvil",
  moviles: "móviles",
  docil: "dócil",
  habil: "hábil",
  habiles: "hábiles",
  unico: "único",
  unica: "única",
  unicos: "únicos",
  unicas: "únicas",
  rapido: "rápido",
  rapida: "rápida",
  rapidos: "rápidos",
  rapidas: "rápidas",
  basico: "básico",
  basica: "básica",
  basicos: "básicos",
  basicas: "básicas",
  clasico: "clásico",
  clasica: "clásica",
  clasicos: "clásicos",
  clasicas: "clásicas",
  maximo: "máximo",
  maxima: "máxima",
  maximos: "máximos",
  maximas: "máximas",
  minimo: "mínimo",
  minima: "mínima",
  minimos: "mínimos",
  minimas: "mínimas",
  optimo: "óptimo",
  optima: "óptima",
  optimos: "óptimos",
  optimas: "óptimas",
  valida: "válida",
  validos: "válidos",
  validas: "válidas",
  solida: "sólida",
  solidos: "sólidos",
  solidas: "sólidas",
  liquida: "líquida",
  liquidos: "líquidos",
  rigido: "rígido",
  rigida: "rígida",
  timido: "tímido",
  timida: "tímida",
  humedo: "húmedo",
  humeda: "húmeda",
  calido: "cálido",
  calida: "cálida",
  acido: "ácido",
  acida: "ácida",
  ultimos: "últimos",
  ultimas: "últimas",
  proximos: "próximos",
  proximas: "próximas",
  proxima: "próxima",
  implicito: "implícito",
  implicita: "implícita",
  implicitos: "implícitos",
  implicitas: "implícitas",
  explicito: "explícito",
  explicita: "explícita",
  explicitos: "explícitos",
  explicitas: "explícitas",
  especifico: "específico",
  especifica: "específica",
  especificos: "específicos",
  especificas: "específicas",
  cientifico: "científico",
  cientifica: "científica",
  cientificos: "científicos",
  cientificas: "científicas",
  academico: "académico",
  academica: "académica",
  academicos: "académicos",
  academicas: "académicas",
  teorico: "teórico",
  teorica: "teórica",
  teoricos: "teóricos",
  teoricas: "teóricas",
  historiador: "historiador",
  historico: "histórico",
  historica: "histórica",
  economico: "económico",
  economica: "económica",
  economicos: "económicos",
  economicas: "económicas",
  electrico: "eléctrico",
  electrica: "eléctrica",
  estatico: "estático",
  estatica: "estática",
  simetrico: "simétrico",
  simetrica: "simétrica",
  asimetrico: "asimétrico",
  asimetrica: "asimétrica",
  cronologico: "cronológico",
  cronologica: "cronológica",
  semantico: "semántico",
  semantica: "semántica",
  socratico: "socrático",
  socratica: "socrática",

  // Sustantivos cotidianos y académicos
  arbol: "árbol",
  arboles: "árboles",
  lapiz: "lápiz",
  azucar: "azúcar",
  carcel: "cárcel",
  futbol: "fútbol",
  cesped: "césped",
  huesped: "huésped",
  angel: "ángel",
  angeles: "ángeles",
  cancer: "cáncer",
  lider: "líder",
  lideres: "líderes",
  caracter: "carácter",
  cadaver: "cadáver",
  dolar: "dólar",
  dolares: "dólares",
  estandar: "estándar",
  estandares: "estándares",
  examenes: "exámenes",
  resumenes: "resúmenes",
  imagenes: "imágenes",
  origenes: "orígenes",
  margenes: "márgenes",
  jovenes: "jóvenes",
  volumenes: "volúmenes",
  ordenes: "órdenes",
  crimenes: "crímenes",
  regimenes: "regímenes",
  sintomas: "síntomas",
  sintoma: "síntoma",
  paginas: "páginas",
  pagina: "página",
  numeros: "números",
  codigos: "códigos",
  codigo: "código",
  metodos: "métodos",
  metodo: "método",
  teoria: "teoría",
  teorias: "teorías",
  hipotesis: "hipótesis",
  sintesis: "síntesis",
  analisis: "análisis",
  enfasis: "énfasis",
  parentesis: "paréntesis",
  matematicas: "matemáticas",
  matematica: "matemática",
  fisica: "física",
  fisicas: "físicas",
  fisico: "físico",
  fisicos: "físicos",
  quimica: "química",
  quimicas: "químicas",
  quimico: "químico",
  quimicos: "químicos",
  logica: "lógica",
  logicas: "lógicas",
  logico: "lógico",
  logicos: "lógicos",
  etica: "ética",
  etico: "ético",
  estetica: "estética",
  estetico: "estético",
  politica: "política",
  politicas: "políticas",
  politico: "político",
  politicos: "políticos",
  estadistica: "estadística",
  estadisticas: "estadísticas",
  informatica: "informática",
  electronica: "electrónica",
  electronico: "electrónico",
  mecanica: "mecánica",
  mecanico: "mecánico",
  dinamica: "dinámica",
  dinamico: "dinámico",
  indice: "índice",
  indices: "índices",
  vertice: "vértice",
  vertices: "vértices",
  modulos: "módulos",
  capitulos: "capítulos",
  articulos: "artículos",
  titulos: "títulos",
  parrafo: "párrafo",
  parrafos: "párrafos",
  silaba: "sílaba",
  silabas: "sílabas",
  esdrujula: "esdrújula",
  esdrujulas: "esdrújulas",
  mayuscula: "mayúscula",
  mayusculas: "mayúsculas",
  minuscula: "minúscula",
  minusculas: "minúsculas",
  gramatica: "gramática",
  ortografia: "ortografía",
  bibliografia: "bibliografía",
  biografia: "biografía",
  monografia: "monografía",
  infografia: "infografía",
  fotografia: "fotografía",
  geografia: "geografía",
  tipografia: "tipografía",
  biologia: "biología",
  psicologia: "psicología",
  sociologia: "sociología",
  filosofia: "filosofía",
  economia: "economía",
  autonomia: "autonomía",
  anatomia: "anatomía",
  astronomia: "astronomía",
  geometria: "geometría",
  trigonometria: "trigonometría",
  simetria: "simetría",
  tecnologia: "tecnología",
  tecnologias: "tecnologías",
  metodologia: "metodología",
  pedagogia: "pedagogía",
  analogia: "analogía",
  ideologia: "ideología",
  cronologia: "cronología",
  epistemologia: "epistemología",
  ontologia: "ontología",
  ingenieria: "ingeniería",
  enfermeria: "enfermería",
  contaduria: "contaduría",
  auditoria: "auditoría",
  tutoria: "tutoría",
  asesoria: "asesoría",
  categoria: "categoría",
  categorias: "categorías",
  mayoria: "mayoría",
  minoria: "minoría",
  energia: "energía",
  energias: "energías",
  alegria: "alegría",
  garantia: "garantía",
  garantias: "garantías",
  compania: "compañía",
  companias: "compañías",
  dia: "día",
  dias: "días",
  pais: "país",
  paises: "países",
  raiz: "raíz",
  raices: "raíces",
  maiz: "maíz",
  oido: "oído",
  oidos: "oídos",
  caida: "caída",
  caidas: "caídas",
  leido: "leído",
  creido: "creído",
  traido: "traído",
  frio: "frío",
  fria: "fría",
  mio: "mío",
  mia: "mía",
  tio: "tío",
  tia: "tía",
  guia: "guía",
  guias: "guías",
  sabado: "sábado",
  sabados: "sábados",
  miercoles: "miércoles",
  cafe: "café",
  sofa: "sofá",
  menu: "menú",
  peru: "Perú",
  bogota: "Bogotá",
  medellin: "Medellín",
  mexico: "México",
  america: "América",
  africa: "África",
  oceania: "Oceanía",
  atlantico: "Atlántico",
  pacifico: "Pacífico",
  calculos: "cálculos",
  formulas: "fórmulas",
  terminos: "términos",
  limites: "límites",
  habitos: "hábitos",
  creditos: "créditos",
  depositos: "depósitos",
  propositos: "propósitos",
  ejercito: "ejército",
  medicos: "médicos",
  medica: "médica",
  musicos: "músicos",
  musica: "música",
  tecnicas: "técnicas",
  tecnicos: "técnicos",
  practicas: "prácticas",
  practicos: "prácticos",
  criticas: "críticas",
  criticos: "críticos",
  grafica: "gráfica",
  graficas: "gráficas",
  grafico: "gráfico",
  graficos: "gráficos",
  algebraico: "algebraico",
  aritmetica: "aritmética",
  ecuacion: "ecuación",
  proposicion: "proposición",
  funcion: "función",
  informacion: "información",
  solucion: "solución",
  definicion: "definición",
  conclusion: "conclusión",
  explicacion: "explicación",
  evaluacion: "evaluación",
  educacion: "educación",
  investigacion: "investigación",
  presentacion: "presentación",
  comunicacion: "comunicación",
  aplicacion: "aplicación",
  relaciones: "relaciones",
  sesion: "sesión",
  decision: "decisión",
  division: "división",
  precision: "precisión",
  comprension: "comprensión",
  expresion: "expresión",
  version: "versión",
  dimension: "dimensión",
  conexion: "conexión",
  reflexion: "reflexión",

  // Verbos y tiempos inequívocos (imperfecto -ía, futuro -rá, condicional -ría, pretérito claro)
  habia: "había",
  habian: "habían",
  habias: "habías",
  habiamos: "habíamos",
  tenia: "tenía",
  tenian: "tenían",
  tenias: "tenías",
  teniamos: "teníamos",
  podia: "podía",
  podian: "podían",
  podias: "podías",
  debia: "debía",
  debian: "debían",
  queria: "quería",
  querian: "querían",
  decia: "decía",
  decian: "decían",
  venia: "venía",
  venian: "venían",
  salia: "salía",
  vivia: "vivía",
  escribia: "escribía",
  aprendia: "aprendía",
  entendia: "entendía",
  sabia_no: "sabía", // manejado abajo si aplica; "sabia" está en AMBIGUOUS_SKIP
  estaria: "estaría",
  estarian: "estarían",
  tendria: "tendría",
  tendrian: "tendrían",
  podria: "podría",
  podrian: "podrían",
  deberia: "debería",
  deberian: "deberían",
  habria: "habría",
  habrian: "habrían",
  haria: "haría",
  harian: "harían",
  diria: "diría",
  sabria: "sabría",
  vendria: "vendría",
  estan: "están",
  estas_no: "estás", // "estas" ambiguo
  estara: "estará",
  estaran: "estarán",
  sera: "será",
  seran: "serán",
  tendra: "tendrá",
  tendran: "tendrán",
  podra: "podrá",
  podran: "podrán",
  habra: "habrá",
  habran: "habrán",
  hara: "hará",
  haran: "harán",
  dara: "dará",
  daran: "darán",
  dira: "dirá",
  diran: "dirán",
  sabran: "sabrán",
  vendra: "vendrá",
  vendran: "vendrán",
  recibi: "recibí",
  aprendi: "aprendí",
  entendi: "entendí",
  escribi: "escribí",
  nacio: "nació",
  murio: "murió",
  volvio: "volvió",
  salio: "salió",
  pidio: "pidió",
  siguio: "siguió",
  sintio: "sintió",
  durmio: "durmió",
  comenzo: "comenzó",
  empezo: "empezó",
  explico: "explicó",
  pregunto: "preguntó",
  respondio: "respondió",
  resolvio: "resolvió",
  demostro: "demostró",
  concluyo: "concluyó",
  incluyo: "incluyó",
  construyo: "construyó",
  destruyo: "destruyó",

  // Adverbios terminados en -mente con tilde heredada
  facilmente: "fácilmente",
  dificilmente: "difícilmente",
  rapidamente: "rápidamente",
  unicamente: "únicamente",
  logicamente: "lógicamente",
  basicamente: "básicamente",
  practicamente: "prácticamente",
  teoricamente: "teóricamente",
  historicamente: "históricamente",
  economicamente: "económicamente",
  automaticamente: "automáticamente",
  especificamente: "específicamente",
  tipicamente: "típicamente",
  criticamente: "críticamente",
  fisicamente: "físicamente",
  quimicamente: "químicamente",
  publicamente: "públicamente",
  ultimamente: "últimamente",
  proximamente: "próximamente",

  // Palabras inequívocas con Ñ
  espanol: "español",
  espanola: "española",
  espanoles: "españoles",
  espanolas: "españolas",
  manana: "mañana",
  mananas: "mañanas",
  pequeno: "pequeño",
  pequena: "pequeña",
  pequenos: "pequeños",
  pequenas: "pequeñas",
  ensenanza: "enseñanza",
  ensenar: "enseñar",
  ensena: "enseña",
  diseno: "diseño",
  disenos: "diseños",
  disenar: "diseñar",
  sueno: "sueño",
  suenos: "sueños",
  companero: "compañero",
  companera: "compañera",
  companeros: "compañeros",
  companeras: "compañeras",
  otono: "otoño",
  nino: "niño",
  nina: "niña",
  ninos: "niños",
  ninas: "niñas",
  ninez: "niñez",
  montana: "montaña",
  montanas: "montañas",
  senalar: "señalar",
  senala: "señala",
  senal: "señal",
  senales: "señales",
  tamano: "tamaño",
  tamanos: "tamaños",
  desempeno: "desempeño",
  empeno: "empeño",
  resena: "reseña",
  resenas: "reseñas",
  contrasena: "contraseña",
  contrasenas: "contraseñas",
  cumpleanos: "cumpleaños",
  dano: "daño",
  danos: "daños",
  bano: "baño",
  banos: "baños",
  engano: "engaño",
  extrano: "extraño",
  extrana: "extraña",
  extranos: "extraños",
  extranas: "extrañas",
  puno: "puño",
  antano: "antaño",
  muneca: "muñeca",
  arana: "araña",
  cabana: "cabaña",
  pestana: "pestaña",
  pina: "piña",
  albanil: "albañil",
  punado: "puñado",

  // Errores frecuentes de teclado / typos en español
  qeu: "que",
  qe: "que",
  poruqe: "porque",
  porqe: "porque",
  proque: "porque",
  porgue: "porque",
  tmb: "también",
  tamben: "también",
  tamebin: "también",
  despeus: "después",
  ahroa: "ahora",
  cuadno: "cuando",
  tegno: "tengo",
  estyo: "estoy",
  peude: "puede",
  hcae: "hace",
  hcaer: "hacer",
  tinee: "tiene",
  teine: "tiene",
  sienpre: "siempre",
  siemrpe: "siempre",
  muhco: "mucho",
  mcuhos: "muchos",
  estduiar: "estudiar",
  universdad: "universidad",
  profersor: "profesor",
  ejmplo: "ejemplo",
  parical: "parcial",
  exmane: "examen",
  resmuen: "resumen",
  aputnes: "apuntes",
  conlcusion: "conclusión",
  defincion: "definición",
  expliacion: "explicación",
  matemaitcas: "matemáticas",
  fomrula: "fórmula",
  ecucaion: "ecuación",
};

const INTERROGATIVE_AFTER_OPEN_MARK: Record<string, string> = {
  que: "qué",
  como: "cómo",
  cuando: "cuándo",
  donde: "dónde",
  cual: "cuál",
  cuales: "cuáles",
  quien: "quién",
  quienes: "quiénes",
  cuanto: "cuánto",
  cuanta: "cuánta",
  cuantos: "cuántos",
  cuantas: "cuántas",
};

const DETERMINER_WORDS = new Set([
  "el",
  "la",
  "los",
  "las",
  "un",
  "una",
  "unos",
  "unas",
  "del",
  "al",
  "este",
  "esta",
  "ese",
  "esa",
  "su",
  "mi",
  "tu",
  "nuestro",
  "nuestra",
]);

const NOUN_AFTER_DETERMINER: Record<string, string> = {
  calculo: "cálculo",
  formula: "fórmula",
  termino: "término",
  limite: "límite",
  publico: "público",
  practica: "práctica",
  practico: "práctico",
  tecnica: "técnica",
  tecnico: "técnico",
  critica: "crítica",
  critico: "crítico",
  diagnostico: "diagnóstico",
  pronostico: "pronóstico",
  catalogo: "catálogo",
  dialogo: "diálogo",
  monologo: "monólogo",
  prologo: "prólogo",
  epilogo: "epílogo",
  animo: "ánimo",
  habito: "hábito",
  credito: "crédito",
  deposito: "depósito",
  proposito: "propósito",
  transito: "tránsito",
  ejercito: "ejército",
  medico: "médico",
  musico: "músico",
  bebe: "bebé",
  rio: "río",
  modulo: "módulo",
  titulo: "título",
  articulo: "artículo",
  capitulo: "capítulo",
  numero: "número",
};

const NON_SPANISH_DIGRAPH_REGEX = /(ss|th|ph|sh|ck|wh|w)/i;
const HAS_ACCENT_REGEX = /[áéíóúü]/i;

function applyMorphologicalAccent(lower: string): string | null {
  if (lower.length < 5) return null;
  if (HAS_ACCENT_REGEX.test(lower)) return null;
  if (NON_SPANISH_DIGRAPH_REGEX.test(lower)) return null;
  if (AMBIGUOUS_SKIP.has(lower)) return null;

  if (/^[a-zñ]{3,}cion$/.test(lower) && lower !== "scion") {
    return `${lower.slice(0, -4)}ción`;
  }
  if (/^[a-zñ]{3,}sion$/.test(lower)) {
    return `${lower.slice(0, -4)}sión`;
  }
  if (/^[a-zñ]{3,}xion$/.test(lower)) {
    return `${lower.slice(0, -4)}xión`;
  }
  if (/^[a-zñ]{3,}ogia(s)?$/.test(lower)) {
    return lower.replace(/ogia(s?)$/, "ogía$1");
  }
  if (/^[a-zñ]{3,}grafia(s)?$/.test(lower)) {
    return lower.replace(/grafia(s?)$/, "grafía$1");
  }
  if (/^[a-zñ]{3,}metria(s)?$/.test(lower)) {
    return lower.replace(/metria(s?)$/, "metría$1");
  }
  if (/^[a-zñ]{3,}nomia(s)?$/.test(lower)) {
    return lower.replace(/nomia(s?)$/, "nomía$1");
  }
  if (/^[a-zñ]{3,}olog[oa](s)?$/.test(lower)) {
    return lower.replace(/olog([oa])(s?)$/, "ólog$1$2");
  }
  if (/^[a-zñ]{3,}ane[oa](s)?$/.test(lower)) {
    return lower.replace(/ane([oa])(s?)$/, "áne$1$2");
  }
  if (/^[a-zñ]{3,}ogene[oa](s)?$/.test(lower)) {
    return lower.replace(/ogene([oa])(s?)$/, "ogéne$1$2");
  }

  const esdrujulaMatch = lower.match(
    /^([a-zñ]{3,})(mat|et|it|log|graf|metr|nom|fon|ton|bol|ast|ist)(ico|ica|icos|icas)$/
  );
  if (esdrujulaMatch) {
    const [, prefix, stem, ending] = esdrujulaMatch;
    const accentedStemMap: Record<string, string> = {
      mat: "mát",
      et: "ét",
      it: "ít",
      log: "lóg",
      graf: "gráf",
      metr: "métr",
      nom: "nóm",
      fon: "fón",
      ton: "tón",
      bol: "ból",
      ast: "ást",
      ist: "íst",
    };
    const accentedStem = accentedStemMap[stem];
    if (accentedStem) {
      return `${prefix}${accentedStem}${ending}`;
    }
  }

  return null;
}

/**
 * Conserva el patrón de mayúsculas/minúsculas del texto original al reemplazarlo.
 */
export function preserveWordCase(original: string, replacement: string): string {
  if (!original || !replacement) return replacement;

  const isAllUpper =
    original === original.toUpperCase() && original !== original.toLowerCase();
  if (isAllUpper) {
    return replacement.toUpperCase();
  }

  const firstChar = original.charAt(0);
  const rest = original.slice(1);
  if (
    firstChar === firstChar.toUpperCase() &&
    firstChar !== firstChar.toLowerCase() &&
    rest === rest.toLowerCase()
  ) {
    return replacement.charAt(0).toUpperCase() + replacement.slice(1);
  }

  return replacement;
}

/**
 * Determina si una palabra inicia una oración (principio de campo, tras . ! ? o tras ¿ ¡ al inicio).
 */
export function shouldCapitalizeSentenceStart(textBeforeWord: string): boolean {
  const before = textBeforeWord || "";
  if (before.length === 0) return true;

  // Al iniciar un bloque tras salto de línea
  if (/^\s*$/.test(before) || /\n\s*$/.test(before)) return true;

  // Tras puntuación de cierre con espacio (. ! ?)
  if (/[.!?]\s+$/.test(before)) return true;

  // Tras signo de apertura ¿ o ¡ cuando abre el texto o abre una nueva oración
  const openMarkMatch = before.match(/(^|[.!?\n]\s*)[¿¡]\s*$/);
  if (openMarkMatch) return true;

  return false;
}

function isProtectedContext(textBeforeWord: string): boolean {
  if (!textBeforeWord) return false;
  // Etiqueta (#tema), mención (@agente) o enlace wiki ([[...]])
  if (/(#|@)$/.test(textBeforeWord)) return true;
  if (/\[\[[^\]\n]*$/.test(textBeforeWord)) return true;
  // URL o dominio pegado (https://..., www.algo, dominio.com)
  if (/(https?:\/\/\S*|www\.\S*|[a-zA-Z0-9-]+\.)$/i.test(textBeforeWord)) return true;
  // Pegado a un dígito (ej. 2da, 10px)
  if (/\d$/.test(textBeforeWord)) return true;
  return false;
}

/**
 * Corrige ortográficamente una palabra española de forma instantánea (0 ms, sin IA).
 * Retorna la palabra corregida si hubo algún cambio, o null si no requiere cambio.
 */
export function autocorrectSpanishWord(
  word: string,
  options?: {
    textBeforeWord?: string;
    ignoredWords?: Set<string>;
    capitalizeSentence?: boolean;
  }
): string | null {
  if (!word || !/^[a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]{2,}$/.test(word)) return null;

  const textBeforeWord = options?.textBeforeWord ?? "";
  if (isProtectedContext(textBeforeWord)) return null;

  const lower = word.toLowerCase();
  if (options?.ignoredWords?.has(lower)) return null;

  let correctedLower: string | null = null;

  // 1. Regla contextual inmediata tras ¿ o ¡ (incluyendo "¿por que")
  if (/[¿¡]\s*$/.test(textBeforeWord) && INTERROGATIVE_AFTER_OPEN_MARK[lower]) {
    correctedLower = INTERROGATIVE_AFTER_OPEN_MARK[lower];
  } else if (/[¿¡]\s*por\s+$/i.test(textBeforeWord) && lower === "que") {
    correctedLower = "qué";
  }

  // 2. Regla contextual determinista tras artículo/determinante
  if (!correctedLower && NOUN_AFTER_DETERMINER[lower]) {
    const prevWordMatch = textBeforeWord.match(/([a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]+)\s+$/);
    if (prevWordMatch && DETERMINER_WORDS.has(prevWordMatch[1].toLowerCase())) {
      correctedLower = NOUN_AFTER_DETERMINER[lower];
    }
  }

  // 3. Diccionario inequívoco (siempre fuera de palabras ambiguas)
  if (!correctedLower && !AMBIGUOUS_SKIP.has(lower) && UNAMBIGUOUS_CORRECTIONS[lower]) {
    correctedLower = UNAMBIGUOUS_CORRECTIONS[lower];
  }

  // 4. Reglas morfológicas seguras (-ción, -sión, -ogía, esdrújulas técnicas)
  if (!correctedLower) {
    correctedLower = applyMorphologicalAccent(lower);
  }

  let candidate = correctedLower ? preserveWordCase(word, correctedLower) : word;

  // 5. Capitalización automática al inicio de oración
  const capitalize = options?.capitalizeSentence ?? true;
  if (capitalize && shouldCapitalizeSentenceStart(textBeforeWord)) {
    const first = candidate.charAt(0);
    if (first === first.toLowerCase() && first !== first.toUpperCase()) {
      candidate = first.toUpperCase() + candidate.slice(1);
    }
  }

  return candidate !== word ? candidate : null;
}

export interface InputAutocorrectResult {
  nextValue: string;
  nextCursor: number;
  correction: {
    original: string;
    corrected: string;
    start: number;
  } | null;
}

/**
 * Aplica autocorrección sobre un valor completo de `<input>` o `<textarea>` cuando el último
 * carácter recién escrito antes del cursor es un delimitador de palabra (` `, `.`, `,`, etc.).
 */
export function applyAutocorrectToInputValue(
  value: string,
  selectionStart: number,
  options?: {
    ignoredWords?: Set<string>;
    capitalizeSentence?: boolean;
  }
): InputAutocorrectResult {
  const safeCursor = Math.max(0, Math.min(value.length, selectionStart));
  if (safeCursor < 2) {
    return { nextValue: value, nextCursor: safeCursor, correction: null };
  }

  const delimiter = value.charAt(safeCursor - 1);
  if (!DELIMITER_REGEX.test(delimiter)) {
    return { nextValue: value, nextCursor: safeCursor, correction: null };
  }

  const textUpToDelimiter = value.slice(0, safeCursor - 1);
  const wordMatch = textUpToDelimiter.match(/([a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]+)$/);
  if (!wordMatch) {
    return { nextValue: value, nextCursor: safeCursor, correction: null };
  }

  const word = wordMatch[1];
  const wordStart = textUpToDelimiter.length - word.length;
  if (wordStart > 0 && WORD_CHAR_REGEX.test(textUpToDelimiter.charAt(wordStart - 1))) {
    return { nextValue: value, nextCursor: safeCursor, correction: null };
  }

  const afterCursor = value.slice(safeCursor);
  if (afterCursor.length > 0 && WORD_CHAR_REGEX.test(afterCursor.charAt(0))) {
    return { nextValue: value, nextCursor: safeCursor, correction: null };
  }

  const textBeforeWord = textUpToDelimiter.slice(0, wordStart);
  const corrected = autocorrectSpanishWord(word, {
    textBeforeWord,
    ignoredWords: options?.ignoredWords,
    capitalizeSentence: options?.capitalizeSentence ?? true,
  });

  if (!corrected || corrected === word) {
    return { nextValue: value, nextCursor: safeCursor, correction: null };
  }

  const nextValue = `${textBeforeWord}${corrected}${delimiter}${afterCursor}`;
  const delta = corrected.length - word.length;

  return {
    nextValue,
    nextCursor: safeCursor + delta,
    correction: {
      original: word,
      corrected,
      start: wordStart,
    },
  };
}

/**
 * Aplica autocorrección a la última palabra del texto (por ejemplo al perder el foco o enviar),
 * sin requerir un carácter delimitador al final.
 */
export function applyAutocorrectAtEnd(
  text: string,
  options?: {
    ignoredWords?: Set<string>;
    capitalizeSentence?: boolean;
  }
): {
  nextText: string;
  correction: { original: string; corrected: string } | null;
} {
  if (!text) return { nextText: text, correction: null };

  const match = text.match(/([a-zA-ZáéíóúüñÁÉÍÓÚÜÑ]{2,})([.,;:!?)\]]*)$/);
  if (!match) return { nextText: text, correction: null };

  const [, word, trailing] = match;
  const wordStart = text.length - word.length - trailing.length;
  if (wordStart > 0 && WORD_CHAR_REGEX.test(text.charAt(wordStart - 1))) {
    return { nextText: text, correction: null };
  }

  const textBeforeWord = text.slice(0, wordStart);
  const corrected = autocorrectSpanishWord(word, {
    textBeforeWord,
    ignoredWords: options?.ignoredWords,
    capitalizeSentence: options?.capitalizeSentence ?? true,
  });

  if (!corrected || corrected === word) {
    return { nextText: text, correction: null };
  }

  return {
    nextText: `${textBeforeWord}${corrected}${trailing}`,
    correction: {
      original: word,
      corrected,
    },
  };
}

export function readAutocorrectEnabled(): boolean {
  if (typeof window === "undefined") return true;
  try {
    const raw = window.localStorage.getItem(AUTOCORRECT_ENABLED_KEY);
    if (raw === "false" || raw === "0") return false;
    return true;
  } catch {
    return true;
  }
}

export function writeAutocorrectEnabled(enabled: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(AUTOCORRECT_ENABLED_KEY, enabled ? "true" : "false");
    window.dispatchEvent(new CustomEvent(AUTOCORRECT_CHANGED_EVENT));
  } catch {
    // ignore storage limits
  }
}

export function readIgnoredAutocorrectWords(): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = window.localStorage.getItem(AUTOCORRECT_IGNORED_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed.filter((w): w is string => typeof w === "string").map((w) => w.toLowerCase())
    );
  } catch {
    return new Set();
  }
}

export function addIgnoredAutocorrectWord(word: string): Set<string> {
  const clean = word.trim().toLowerCase();
  const current = readIgnoredAutocorrectWords();
  if (!clean) return current;

  current.add(clean);
  const trimmedList = Array.from(current).slice(-MAX_IGNORED_WORDS);
  const nextSet = new Set(trimmedList);

  if (typeof window !== "undefined") {
    try {
      window.localStorage.setItem(AUTOCORRECT_IGNORED_KEY, JSON.stringify(trimmedList));
      window.dispatchEvent(new CustomEvent(AUTOCORRECT_CHANGED_EVENT));
    } catch {
      // ignore storage limits
    }
  }
  return nextSet;
}
