'use strict';

// Contenu bilingue (en = anglais, fr = français).

const PLANS = {
  free: {
    id: 'free',
    name: { en: 'Discovery', fr: 'Découverte' },
    price: { en: '€0', fr: '0 €' },
    period: { en: 'forever', fr: 'pour toujours' },
    features: {
      en: ['The full 40-question RISE self-esteem test', 'Daily mood check-in & gratitude journal', 'Your daily RISE action (first 3 days)', '2 free audio sessions', 'The first chapters of the book'],
      fr: ['Le test RISE complet en 40 questions', 'Humeur du jour et journal de gratitude', 'Votre action RISE du jour (3 premiers jours)', '2 séances audio offertes', 'Les premiers chapitres du livre'],
    },
  },
  monthly: {
    id: 'monthly',
    name: { en: 'RISE Premium – Monthly', fr: 'RISE Premium – Mensuel' },
    price: { en: '€7.99', fr: '7,99 €' },
    period: { en: 'per month', fr: 'par mois' },
    trialDays: 7,
    features: {
      en: ['The complete 30-day RISE program', 'All audio sessions', 'The full RISE book', 'Private chat with Dr. Nassif', 'Unlimited history & progress tracking'],
      fr: ['Le programme RISE complet de 30 jours', 'Toutes les séances audio', 'Le livre RISE en entier', 'Messagerie privée avec Dr Nassif', 'Historique et suivi des progrès illimités'],
    },
  },
  yearly: {
    id: 'yearly',
    name: { en: 'RISE Premium – Yearly', fr: 'RISE Premium – Annuel' },
    price: { en: '€59.99', fr: '59,99 €' },
    period: { en: 'per year', fr: 'par an' },
    note: { en: 'only €5.00/month · save 37%', fr: 'soit 5,00 €/mois · −37 %' },
    trialDays: 7,
    featured: true,
    features: {
      en: ['Everything in Monthly', '4 months free vs. monthly', 'Early access to new sessions'],
      fr: ['Tout le Premium mensuel', '4 mois offerts par rapport au mensuel', 'Accès en avant-première aux nouvelles séances'],
    },
  },
};

// ---------- Test RISE (40 questions, échelle de Likert à 5 points) ----------
// positive = true : énoncé positif (Tout à fait d'accord = 5 points).
// positive = false : énoncé négatif, score inversé.
// ⚠️ Clé de cotation et seuils reconstitués à partir du questionnaire public :
//    à faire valider par Dr Nassif (voir TEST_BANDS).
const TEST = [
  [false, 'I have the feeling there is nothing that I can do well.', 'J’ai le sentiment qu’il n’y a rien que je sache bien faire.'],
  [false, 'I feel inferior to most of the people I know.', 'Je me sens inférieur·e à la plupart des gens que je connais.'],
  [false, 'I feel bothered about what other people think of me.', 'Ce que les autres pensent de moi me préoccupe.'],
  [false, 'When I talk in front of a class or group of people, I feel worried or afraid.', 'Quand je parle devant une classe ou un groupe, je me sens inquiet·ète ou j’ai peur.'],
  [true, 'I feel that I am a person of worth.', 'Je sens que je suis une personne de valeur.'],
  [true, 'I feel confident about my abilities.', 'J’ai confiance en mes capacités.'],
  [true, 'I feel that others respect and admire me.', 'Je sens que les autres me respectent et m’admirent.'],
  [true, 'I feel that I handle myself quite well at social gatherings.', 'Je sens que je me débrouille plutôt bien en société.'],
  [false, 'I tend to project an image of myself that "I am not good enough for you".', 'J’ai tendance à donner l’image de quelqu’un qui « n’est pas assez bien pour vous ».'],
  [false, 'I feel unattractive.', 'Je me trouve peu attirant·e.'],
  [true, 'If I make a mistake or an error, it doesn’t take me a long time to get over it.', 'Quand je fais une erreur, je ne mets pas longtemps à m’en remettre.'],
  [true, 'I make friends easily.', 'Je me fais facilement des amis.'],
  [true, 'I often have the feeling that I can do everything well.', 'J’ai souvent le sentiment de pouvoir tout bien faire.'],
  [false, 'It is difficult for me to accept criticism.', 'J’ai du mal à accepter la critique.'],
  [false, 'I wish I could have more respect for myself.', 'J’aimerais avoir plus de respect pour moi-même.'],
  [false, 'When I was a child, I felt inferior or inadequate.', 'Enfant, je me sentais inférieur·e ou pas à la hauteur.'],
  [false, 'I tend to please others from fear of losing them.', 'J’ai tendance à faire plaisir aux autres par peur de les perdre.'],
  [false, 'I dislike myself.', 'Je ne m’aime pas.'],
  [false, 'All in all, I am inclined to feel that I am a failure.', 'Tout bien considéré, j’ai tendance à me voir comme un échec.'],
  [false, 'I often feel embarrassed and unsure.', 'Je me sens souvent gêné·e et peu sûr·e de moi.'],
  [true, 'I feel valued and needed.', 'Je me sens apprécié·e et utile.'],
  [false, 'I am often troubled with shyness.', 'Je suis souvent gêné·e par ma timidité.'],
  [false, 'I feel anxious going into a room where people have already gathered and are talking together.', 'Je me sens anxieux·se en entrant dans une pièce où des gens sont déjà réunis et discutent.'],
  [false, 'I am worried about the next bad thing that will happen to me.', 'Je m’inquiète de la prochaine mauvaise chose qui va m’arriver.'],
  [false, 'I want to get out from the situation I am in.', 'Je veux sortir de la situation dans laquelle je suis.'],
  [false, 'I often feel that most of my friends are more attractive than myself.', 'J’ai souvent l’impression que la plupart de mes amis sont plus attirants que moi.'],
  [false, 'I don’t feel comfortable when starting a conversation with people I don’t know.', 'Je ne suis pas à l’aise pour engager la conversation avec des inconnus.'],
  [true, 'I think others have a very favorable opinion of me.', 'Je pense que les autres ont une très bonne opinion de moi.'],
  [true, 'I feel as smart or smarter than others.', 'Je me sens aussi intelligent·e, voire plus, que les autres.'],
  [true, 'I feel confident to succeed in life.', 'J’ai confiance en ma réussite dans la vie.'],
  [true, 'I tend to trust others easily.', 'J’ai tendance à faire facilement confiance aux autres.'],
  [true, 'I take a positive attitude toward myself.', 'J’ai une attitude positive envers moi-même.'],
  [false, 'I often feel discouraged with myself and wonder whether anything is worthwhile.', 'Je me sens souvent découragé·e et je me demande si quoi que ce soit en vaut la peine.'],
  [false, 'I often search for other’s approval.', 'Je recherche souvent l’approbation des autres.'],
  [false, 'Other people regard me as a failure.', 'Les autres me considèrent comme un échec.'],
  [false, 'I tend to magnify my mistakes and minimize my successes.', 'J’ai tendance à grossir mes erreurs et à minimiser mes réussites.'],
  [true, 'I am proud of myself.', 'Je suis fier·e de moi.'],
  [false, 'I worry about whether other people like to be with me.', 'Je me demande avec inquiétude si les autres aiment être avec moi.'],
  [false, 'Others can perceive that I have difficulties in my life.', 'Les autres peuvent percevoir que j’ai des difficultés dans ma vie.'],
  [true, 'On the whole I am satisfied with myself.', 'Dans l’ensemble, je suis satisfait·e de moi.'],
].map(([positive, en, fr]) => ({ positive, en, fr }));

const LIKERT = {
  en: ['Strongly Disagree', 'Disagree', 'Neutral', 'Agree', 'Strongly Agree'],
  fr: ['Pas du tout d’accord', 'Pas d’accord', 'Neutre', 'D’accord', 'Tout à fait d’accord'],
};

// Score converti en pourcentage (0 à 100). Seuils à valider avec Dr Nassif.
const TEST_BANDS = [
  { max: 39, key: 'low', en: 'Low self-esteem', fr: 'Estime de soi faible',
    text: {
      en: 'Self-doubt and negative self-talk are weighing on you right now. The good news: self-esteem can be rebuilt through small, repeated actions. Start the 30-day RISE program today, at your own pace.',
      fr: 'Le doute et la petite voix critique pèsent sur vous en ce moment. Bonne nouvelle : l’estime de soi se reconstruit par de petites actions répétées. Commencez le programme RISE de 30 jours, à votre rythme.',
    } },
  { max: 69, key: 'average', en: 'Average self-esteem', fr: 'Estime de soi moyenne',
    text: {
      en: 'You have solid foundations, but some situations still shake your confidence. A few minutes of daily practice will help you consolidate it and react better to criticism and pressure.',
      fr: 'Vous avez de bonnes bases, mais certaines situations ébranlent encore votre confiance. Quelques minutes de pratique par jour vous aideront à la consolider et à mieux réagir aux critiques et à la pression.',
    } },
  { max: 100, key: 'high', en: 'High self-esteem', fr: 'Estime de soi élevée',
    text: {
      en: 'You have a positive and stable view of yourself. Keep nurturing it: RISE helps you maintain this balance and develop your full potential.',
      fr: 'Vous avez une image de vous positive et stable. Continuez à l’entretenir : RISE vous aide à garder cet équilibre et à exprimer tout votre potentiel.',
    } },
];

function scoreTest(answers) {
  if (!Array.isArray(answers) || answers.length !== TEST.length) return null;
  let raw = 0;
  for (let i = 0; i < TEST.length; i++) {
    const a = Number(answers[i]);
    if (![1, 2, 3, 4, 5].includes(a)) return null;
    raw += TEST[i].positive ? a : 6 - a;
  }
  const percent = Math.round(((raw - 40) / 160) * 100);
  const band = TEST_BANDS.find((b) => percent <= b.max);
  return { raw, percent, level: band.key };
}

const DEMOGRAPHICS = {
  gender: ['male', 'female', 'other'],
  age: ['<12', '12-17', '18-23', '24-29', '30-35', '36-41', '42-47', '48-53', '54-59', '60-65', '66-71', '72-77', '78-83', '>83'],
  education: ['vocational', 'high_school', 'undergraduate', 'graduate'],
};

// ---------- Programme RISE de 30 jours : une action de 3 à 8 minutes par jour ----------
const PROGRAM = [
  ['Write down three things you appreciate about yourself.', 'Écrivez trois choses que vous appréciez chez vous.'],
  ['List three small wins of your day and the quality each one required.', 'Notez trois petites victoires de la journée et la qualité que chacune a demandée.'],
  ['Notice your inner critic: write down three sentences it tells you.', 'Repérez votre critique intérieur : notez trois phrases qu’il vous dit.'],
  ['Answer each of those sentences the way a caring friend would.', 'Répondez à chacune de ces phrases comme le ferait un ami bienveillant.'],
  ['Complete one small task you have been putting off.', 'Accomplissez une petite tâche que vous repoussez depuis longtemps.'],
  ['Ask someone close to you which quality they see in you.', 'Demandez à un proche quelle qualité il voit en vous.'],
  ['Weekly review: what did you notice about yourself this week?', 'Bilan de la semaine : qu’avez-vous remarqué sur vous-même ?'],
  ['Say “no” to one request that does not suit you.', 'Dites « non » à une demande qui ne vous convient pas.'],
  ['Take 20 minutes just for yourself, without guilt.', 'Prenez 20 minutes rien que pour vous, sans culpabiliser.'],
  ['List five difficulties you have overcome in your life.', 'Listez cinq difficultés que vous avez surmontées dans votre vie.'],
  ['Tidy one space of your daily life: taking care of your surroundings.', 'Rangez un espace de votre quotidien : prendre soin de son cadre.'],
  ['Write yourself a letter from a friend who loves you unconditionally.', 'Écrivez-vous une lettre de la part d’un ami qui vous aime sans condition.'],
  ['Spend one day away from social media.', 'Passez une journée sans réseaux sociaux.'],
  ['Weekly review: which win are you proud of?', 'Bilan de la semaine : de quelle victoire êtes-vous fier·e ?'],
  ['Identify your five core values.', 'Identifiez vos cinq valeurs essentielles.'],
  ['Do one action aligned with one of those values.', 'Faites une action alignée avec l’une de ces valeurs.'],
  ['Accept a compliment without minimizing it: simply say “thank you”.', 'Acceptez un compliment sans le minimiser : dites simplement « merci ».'],
  ['Learn something new for 15 minutes.', 'Apprenez quelque chose de nouveau pendant 15 minutes.'],
  ['Clearly express one of your needs to someone.', 'Exprimez clairement un de vos besoins à quelqu’un.'],
  ['Move for 20 minutes: walk, dance, exercise.', 'Bougez 20 minutes : marche, danse, sport.'],
  ['Weekly review: what has changed since day 1?', 'Bilan de la semaine : qu’est-ce qui a changé depuis le jour 1 ?'],
  ['Rewrite a past failure as a lesson learned.', 'Réécrivez un échec passé sous la forme d’une leçon apprise.'],
  ['Do something kind for someone, expecting nothing in return.', 'Faites un geste gentil pour quelqu’un, sans rien attendre en retour.'],
  ['Set a boundary calmly: describe, express, specify, explain the benefit.', 'Posez une limite calmement : décrivez, exprimez, précisez, expliquez le bénéfice.'],
  ['Write down ten qualities you have.', 'Notez dix qualités que vous possédez.'],
  ['Wear something in which you feel good about yourself.', 'Portez une tenue dans laquelle vous vous sentez bien.'],
  ['Set yourself a small goal for next month.', 'Fixez-vous un petit objectif pour le mois prochain.'],
  ['Write a letter to yourself one year from now.', 'Écrivez une lettre à vous-même dans un an.'],
  ['Retake the RISE test and compare your score.', 'Refaites le test RISE et comparez votre score.'],
  ['Celebrate: you completed 30 days. Treat yourself.', 'Célébrez : vous avez tenu 30 jours. Faites-vous plaisir.'],
].map(([en, fr]) => ({ en, fr }));
const FREE_PROGRAM_DAYS = 3;

const AFFIRMATIONS = [
  ['I have the right to take up space.', 'J’ai le droit d’occuper de la place.'],
  ['My mistakes teach me; they do not define me.', 'Mes erreurs m’apprennent, elles ne me définissent pas.'],
  ['I deserve respect, including my own.', 'Je mérite le respect, y compris le mien.'],
  ['I can move forward at my own pace.', 'Je peux avancer à mon rythme.'],
  ['What I feel is legitimate.', 'Ce que je ressens est légitime.'],
  ['I am more than my results.', 'Je suis plus que mes résultats.'],
  ['I can say no without justifying myself.', 'Je peux dire non sans me justifier.'],
  ['I allow myself to be proud of small victories.', 'Je m’autorise à être fier·e de petites victoires.'],
  ['I speak to myself the way I would speak to a friend.', 'Je me parle comme je parlerais à un ami.'],
  ['I do not need to be perfect to be worthy.', 'Je n’ai pas besoin d’être parfait·e pour avoir de la valeur.'],
  ['Today I do my best, and that is enough.', 'Aujourd’hui, je fais de mon mieux, et c’est suffisant.'],
  ['My needs matter as much as anyone else’s.', 'Mes besoins comptent autant que ceux des autres.'],
  ['I can change my mind and grow.', 'Je peux changer d’avis et grandir.'],
  ['Every small action builds my confidence.', 'Chaque petite action construit ma confiance.'],
].map(([en, fr]) => ({ en, fr }));

// ---------- FAQ (réponses à faire relire par RISE) ----------
const FAQ = [
  { q: { en: 'What is the RISE Self-Esteem Method?', fr: 'Qu’est-ce que la méthode RISE ?' },
    a: { en: 'RISE (Rapid Improvement Self-Esteem) is a method created by Dr. Sam Nassif, Ph.D., PCC, that builds self-esteem through good actions. It only requires 3 to 8 minutes a day.',
      fr: 'RISE (Rapid Improvement Self-Esteem) est une méthode créée par Dr Sam Nassif, Ph.D., PCC, qui construit l’estime de soi par de bonnes actions. Elle ne demande que 3 à 8 minutes par jour.' } },
  { q: { en: 'Why was RISE Self-Esteem created?', fr: 'Pourquoi RISE a-t-elle été créée ?' },
    a: { en: 'Low self-esteem makes decisions difficult and holds people back from expressing their potential. RISE crowns 25 years of research and coaching experience to give everyone simple keys to break old patterns.',
      fr: 'Une faible estime de soi rend les décisions difficiles et empêche d’exprimer son potentiel. RISE est l’aboutissement de 25 ans de recherche et de coaching pour donner à chacun des clés simples afin de sortir des vieux schémas.' } },
  { q: { en: 'Why should I trust RISE®?', fr: 'Pourquoi faire confiance à RISE® ?' },
    a: { en: 'RISE was designed by an ICF Professional Certified Coach, qualified in EQ-i 2.0 and MBTI, who has created several psychometric instruments.',
      fr: 'RISE a été conçue par un coach certifié PCC par l’ICF, qualifié EQ-i 2.0 et MBTI, créateur de plusieurs outils psychométriques.' } },
  { q: { en: 'How can RISE® help me improve my self-esteem?', fr: 'Comment RISE® m’aide-t-elle à améliorer mon estime de soi ?' },
    a: { en: 'Measure where you stand with the free test, then follow one short daily action, listen to the audio sessions, read the book and ask Dr. Nassif your questions. Retake the test to see your progress.',
      fr: 'Mesurez où vous en êtes avec le test gratuit, puis suivez une courte action par jour, écoutez les séances audio, lisez le livre et posez vos questions à Dr Nassif. Refaites le test pour voir vos progrès.' } },
  { q: { en: 'Does it replace therapy?', fr: 'Est-ce que cela remplace une thérapie ?' },
    a: { en: 'No. RISE is a personal development tool, not a medical treatment. If you are in distress, contact a health professional or an emergency number.',
      fr: 'Non. RISE est un outil de développement personnel, pas un traitement médical. Si vous êtes en détresse, contactez un professionnel de santé ou un numéro d’urgence.' } },
  { q: { en: 'How do I cancel my subscription?', fr: 'Comment résilier mon abonnement ?' },
    a: { en: 'At any time from your Account page. If you subscribed in the app, cancel from your App Store or Google Play settings. You keep Premium access until the end of the paid period.',
      fr: 'À tout moment depuis la page Compte. Si vous vous êtes abonné·e dans l’application, résiliez depuis les réglages App Store ou Google Play. L’accès Premium reste actif jusqu’à la fin de la période payée.' } },
  { q: { en: 'I have more questions: what should I do?', fr: 'J’ai d’autres questions : que faire ?' },
    a: { en: 'Use the contact form or write to info@riseselfesteem.com.', fr: 'Utilisez le formulaire de contact ou écrivez à info@riseselfesteem.com.' } },
];

module.exports = { PLANS, TEST, LIKERT, TEST_BANDS, scoreTest, DEMOGRAPHICS, PROGRAM, FREE_PROGRAM_DAYS, AFFIRMATIONS, FAQ };
