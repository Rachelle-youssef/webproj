// Display milestones count completed blood donations, never offers or medicine batches.
export const DONOR_LEVELS = [
  { name: 'First Drop', minimum: 1, icon: 'droplet' },
  { name: 'Life Saver', minimum: 5, icon: 'heart-handshake' },
  { name: 'Hero', minimum: 10, icon: 'shield-check' }
];

export function donorMilestone(total) {
  const count = Math.max(0, Math.floor(Number(total) || 0));
  const earned = DONOR_LEVELS.filter((level) => count >= level.minimum);
  const current = earned.at(-1) || null;
  return { count, current };
}

export const SCREENING_QUESTIONS = [
  {
    name: 'age',
    label: 'Are you aged 18–65?',
    safe: 'yes',
    review: 'Ask the donation team about its age limits and consent requirements.'
  },
  {
    name: 'weight',
    label: 'Do you weigh at least 50 kg?',
    safe: 'yes',
    review: 'Ask the donation team whether your weight meets its collection requirements.'
  },
  {
    name: 'well',
    label: 'Do you feel well today, without fever or an infection?',
    safe: 'yes',
    review: 'Discuss your current health with the donation team.'
  },
  {
    name: 'recent_donation',
    label: 'Have you given whole blood anywhere in the past 56 days?',
    safe: 'no',
    review:
      'Confirm your last donation date with staff, including donations outside LifeLink.'
  },
  {
    name: 'travel',
    label:
      'Have you travelled outside Lebanon in the past 12 months, or lived in a malaria-risk area?',
    safe: 'no',
    review:
      'Tell staff where and when you travelled or lived. Any waiting period depends on the destination and local policy.'
  },
  {
    name: 'tattoo',
    label: 'Have you had a tattoo or body piercing in the past 6 months?',
    safe: 'no',
    review:
      'Tell staff the procedure date and where it was performed. A waiting period may apply under local policy.'
  },
  {
    name: 'medication',
    label: 'Are you taking any medication or receiving treatment?',
    safe: 'no',
    review:
      'Ask staff to review your medication and the condition being treated. Do not stop prescribed medication to donate.'
  }
];

// Browser preview; the server independently enforces screening for donation actions.
export function assessDonorScreening(answers, interval) {
  if (
    SCREENING_QUESTIONS.some((q) => !['yes', 'no', 'unsure'].includes(answers[q.name]))
  ) {
    throw new Error('Answer every question before checking your result.');
  }
  if (typeof interval?.eligible !== 'boolean') {
    throw new Error('The donation waiting period could not be checked. Try again.');
  }
  const wait = [];
  const review = [];
  if (!interval.eligible) {
    wait.push(
      `Your recorded donation waiting period ends on ${interval.next_eligible_date}.`
    );
  }
  if (answers.well === 'no')
    wait.push(
      'Wait until you have recovered from illness and discuss returning with the donation team.'
    );
  if (answers.recent_donation === 'yes')
    wait.push(
      'Wait at least 56 days after your most recent whole-blood donation, including donations outside LifeLink. Staff may require a longer interval.'
    );
  for (const q of SCREENING_QUESTIONS) {
    if (
      answers[q.name] !== q.safe &&
      !(q.name === 'well' && answers.well === 'no') &&
      !(q.name === 'recent_donation' && answers.recent_donation === 'yes')
    )
      review.push(q.review);
  }
  return {
    status: wait.length ? 'wait' : review.length ? 'review' : 'ready',
    title: wait.length
      ? 'Wait before donating'
      : review.length
        ? 'Check with the donation team first'
        : 'Ready for donor screening',
    reasons: [...wait, ...review]
  };
}
