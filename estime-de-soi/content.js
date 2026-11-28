'use strict';

const PLANS = {
  free: {
    id: 'free',
    name: 'Découverte',
    price: '0 €',
    period: 'pour toujours',
    features: [
      'Check-in d’humeur quotidien',
      'Journal de gratitude (7 derniers jours visibles)',
      'Affirmation du jour',
      '3 exercices guidés',
      'Les 3 premiers jours du programme 30 jours',
      'Test d’estime de soi (Rosenberg)',
    ],
  },
  monthly: {
    id: 'monthly',
    name: 'Premium mensuel',
    price: '7,99 €',
    period: 'par mois',
    trialDays: 7,
    features: [
      'Tout le plan Découverte',
      'Programme complet de 30 jours',
      'Bibliothèque de 12 exercices guidés',
      'Historique illimité du journal',
      'Suivi de l’humeur sur 90 jours',
      'Historique de vos résultats au test',
    ],
  },
  yearly: {
    id: 'yearly',
    name: 'Premium annuel',
    price: '59,99 €',
    period: 'par an',
    note: 'soit 5,00 €/mois · −37 %',
    trialDays: 7,
    featured: true,
    features: [
      'Tout le Premium mensuel',
      '4 mois offerts par rapport au mensuel',
      'Accès prioritaire aux nouveaux programmes',
    ],
  },
};

const AFFIRMATIONS = [
  'J’ai le droit d’occuper de la place.',
  'Mes erreurs m’apprennent, elles ne me définissent pas.',
  'Je mérite le respect, y compris le mien.',
  'Je peux avancer à mon rythme.',
  'Ce que je ressens est légitime.',
  'Je suis plus que mes résultats.',
  'Je peux dire non sans me justifier.',
  'Je m’autorise à être fier·e de petites victoires.',
  'Je me parle comme je parlerais à un ami.',
  'Je n’ai pas besoin d’être parfait·e pour avoir de la valeur.',
  'Aujourd’hui, je fais de mon mieux, et c’est suffisant.',
  'Je choisis de voir ce qui va bien en moi.',
  'Mes besoins comptent autant que ceux des autres.',
  'Je peux changer d’avis et grandir.',
];

const EXERCISES = [
  {
    id: 'trois-victoires', title: 'Les 3 victoires du jour', minutes: 5, premium: false,
    intro: 'Entraîner son attention à repérer ce qui fonctionne.',
    steps: [
      'Notez trois choses que vous avez réussies aujourd’hui, même minuscules.',
      'Pour chacune, écrivez quelle qualité vous avez mobilisée (patience, courage…).',
      'Relisez la liste à voix haute et prenez une respiration lente.',
    ],
  },
  {
    id: 'ami-bienveillant', title: 'La lettre de l’ami bienveillant', minutes: 10, premium: false,
    intro: 'Remplacer l’autocritique par l’autocompassion.',
    steps: [
      'Pensez à une situation où vous vous êtes jugé·e sévèrement.',
      'Imaginez un ami qui vous aime sans condition et connaît vos forces.',
      'Écrivez-vous une lettre de sa part : ce qu’il comprend, ce qu’il vous dirait.',
      'Relisez-la lentement. Gardez-la pour les jours difficiles.',
    ],
  },
  {
    id: 'respiration-ancrage', title: 'Respiration d’ancrage 4-6', minutes: 3, premium: false,
    intro: 'Calmer le corps pour apaiser la petite voix critique.',
    steps: [
      'Inspirez par le nez en comptant jusqu’à 4.',
      'Expirez par la bouche en comptant jusqu’à 6.',
      'Répétez 10 fois en posant une main sur la poitrine.',
    ],
  },
  {
    id: 'pensees-automatiques', title: 'Démonter une pensée automatique', minutes: 10, premium: true,
    intro: 'Technique issue des thérapies cognitives et comportementales.',
    steps: [
      'Écrivez la pensée négative telle quelle (« Je suis nul·le »).',
      'Listez les preuves pour, puis les preuves contre.',
      'Repérez la distorsion : généralisation, tout ou rien, lecture de pensée…',
      'Reformulez une pensée plus juste et plus nuancée.',
      'Notez votre niveau de croyance avant/après (0 à 100).',
    ],
  },
  {
    id: 'inventaire-forces', title: 'L’inventaire de mes forces', minutes: 15, premium: true,
    intro: 'Rendre visibles les qualités qu’on oublie.',
    steps: [
      'Listez 10 qualités que vous possédez (demandez à un proche si besoin).',
      'Pour 3 d’entre elles, retrouvez un souvenir concret qui la prouve.',
      'Choisissez une force à utiliser volontairement demain.',
    ],
  },
  {
    id: 'limites', title: 'Poser une limite en douceur', minutes: 10, premium: true,
    intro: 'S’affirmer sans agressivité grâce à la méthode DESC.',
    steps: [
      'Décrivez les faits, sans jugement.',
      'Exprimez ce que vous ressentez avec « je ».',
      'Spécifiez ce que vous souhaitez concrètement.',
      'Conséquences : dites ce que cela changera de positif.',
      'Entraînez-vous à voix haute ou par écrit.',
    ],
  },
  {
    id: 'miroir', title: 'Le miroir bienveillant', minutes: 3, premium: true,
    intro: 'Apprivoiser son image avec douceur.',
    steps: [
      'Regardez-vous dans un miroir pendant 30 secondes.',
      'Dites une phrase gentille sur vous (pas forcément physique).',
      'Notez ce que vous avez ressenti, sans jugement.',
    ],
  },
  {
    id: 'comparaison', title: 'Sortir de la comparaison', minutes: 8, premium: true,
    intro: 'Se comparer à soi-même plutôt qu’aux autres.',
    steps: [
      'Notez une comparaison récente qui vous a blessé·e.',
      'Que ne voyez-vous pas de la vie de cette personne ?',
      'Comparez-vous plutôt à vous-même il y a un an : qu’est-ce qui a progressé ?',
    ],
  },
  {
    id: 'valeurs', title: 'Clarifier mes valeurs', minutes: 15, premium: true,
    intro: 'Une estime de soi solide repose sur l’alignement avec ses valeurs.',
    steps: [
      'Choisissez 5 valeurs essentielles (honnêteté, liberté, famille…).',
      'Pour chacune, notez de 1 à 10 à quel point vous la vivez.',
      'Choisissez une petite action pour la valeur la moins bien notée.',
    ],
  },
  {
    id: 'echec', title: 'Réécrire un échec', minutes: 12, premium: true,
    intro: 'Transformer un souvenir douloureux en apprentissage.',
    steps: [
      'Racontez brièvement un échec qui vous pèse encore.',
      'Qu’est-ce qui ne dépendait pas de vous ?',
      'Qu’avez-vous appris, et qu’en avez-vous fait depuis ?',
      'Écrivez la phrase : « Cet épisode m’a appris que… »',
    ],
  },
  {
    id: 'compliments', title: 'Accepter un compliment', minutes: 5, premium: true,
    intro: 'Arrêter de minimiser ce que les autres voient en vous.',
    steps: [
      'Rappelez-vous le dernier compliment reçu.',
      'Comment l’avez-vous accueilli ? L’avez-vous minimisé ?',
      'Entraînez-vous à répondre simplement : « Merci, ça me fait plaisir. »',
    ],
  },
  {
    id: 'scan-corporel', title: 'Scan corporel bienveillant', minutes: 10, premium: true,
    intro: 'Se reconnecter à son corps avec gratitude.',
    steps: [
      'Allongez-vous, fermez les yeux, respirez lentement.',
      'Parcourez votre corps des pieds à la tête.',
      'Remerciez chaque partie pour ce qu’elle vous permet de faire.',
    ],
  },
];

const PROGRAM = [
  'Écrivez trois choses que vous appréciez chez vous.',
  'Faites l’exercice « Les 3 victoires du jour ».',
  'Remarquez votre voix critique : notez 3 phrases qu’elle vous dit.',
  'Répondez à chacune de ces phrases comme le ferait un ami.',
  'Accomplissez une petite tâche repoussée depuis longtemps.',
  'Demandez à un proche une qualité qu’il voit en vous.',
  'Bilan de semaine : qu’avez-vous remarqué ?',
  'Dites « non » à une demande qui ne vous convient pas.',
  'Prenez 20 minutes rien que pour vous, sans culpabiliser.',
  'Listez 5 difficultés que vous avez surmontées dans votre vie.',
  'Rangez un espace de votre quotidien : prendre soin de son cadre.',
  'Écrivez votre lettre de l’ami bienveillant.',
  'Évitez les réseaux sociaux pendant une journée.',
  'Bilan de semaine : quelle victoire vous rend fier·e ?',
  'Identifiez vos 5 valeurs essentielles.',
  'Faites une action alignée avec l’une d’elles.',
  'Acceptez un compliment sans le minimiser.',
  'Apprenez quelque chose de nouveau pendant 15 minutes.',
  'Exprimez un besoin clairement à quelqu’un.',
  'Bougez 20 minutes : marche, danse, sport.',
  'Bilan de semaine : qu’est-ce qui a changé ?',
  'Réécrivez un échec en apprentissage.',
  'Faites un geste gentil pour quelqu’un, sans rien attendre.',
  'Posez une limite avec la méthode DESC.',
  'Notez 10 qualités que vous possédez.',
  'Choisissez une tenue dans laquelle vous vous sentez bien.',
  'Fixez-vous un petit objectif pour le mois prochain.',
  'Écrivez une lettre à vous-même dans un an.',
  'Refaites le test d’estime de soi et comparez.',
  'Célébrez : vous avez tenu 30 jours. Offrez-vous un moment de plaisir.',
];
const FREE_PROGRAM_DAYS = 3;

// Échelle d'estime de soi de Rosenberg (1965), adaptation française.
// reverse = item formulé négativement (score inversé).
const ROSENBERG = [
  { q: 'Je pense que je suis une personne de valeur, au moins égale à n’importe qui d’autre.', reverse: false },
  { q: 'Je pense que je possède un certain nombre de belles qualités.', reverse: false },
  { q: 'Tout bien considéré, je suis porté·e à me considérer comme un·e raté·e.', reverse: true },
  { q: 'Je suis capable de faire les choses aussi bien que la majorité des gens.', reverse: false },
  { q: 'Je sens peu de raisons d’être fier·e de moi.', reverse: true },
  { q: 'J’ai une attitude positive vis-à-vis de moi-même.', reverse: false },
  { q: 'Dans l’ensemble, je suis satisfait·e de moi.', reverse: false },
  { q: 'J’aimerais avoir plus de respect pour moi-même.', reverse: true },
  { q: 'Parfois, je me sens vraiment inutile.', reverse: true },
  { q: 'Il m’arrive de penser que je suis une personne sans valeur.', reverse: true },
];

function rosenbergScore(answers) {
  if (!Array.isArray(answers) || answers.length !== ROSENBERG.length) return null;
  let total = 0;
  for (let i = 0; i < ROSENBERG.length; i++) {
    const a = Number(answers[i]);
    if (![1, 2, 3, 4].includes(a)) return null;
    total += ROSENBERG[i].reverse ? 5 - a : a;
  }
  let level;
  if (total < 25) level = 'très faible';
  else if (total < 31) level = 'faible';
  else if (total < 35) level = 'moyenne';
  else if (total < 39) level = 'forte';
  else level = 'très forte';
  return { total, level };
}

module.exports = { PLANS, AFFIRMATIONS, EXERCISES, PROGRAM, FREE_PROGRAM_DAYS, ROSENBERG, rosenbergScore };
