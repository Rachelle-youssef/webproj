// Screening is evaluated on every offer/acceptance; never trust a client outcome.
'use strict';
const { ValidationError, ConflictError } = require('../shared/errors');
const SAFE_ANSWERS = {
  age: 'yes',
  weight: 'yes',
  well: 'yes',
  recent_donation: 'no',
  travel: 'no',
  tattoo: 'no',
  medication: 'no'
};
function assessScreening(answers) {
  const keys = Object.keys(SAFE_ANSWERS);
  if (
    !answers ||
    typeof answers !== 'object' ||
    Array.isArray(answers) ||
    Object.keys(answers).length !== keys.length ||
    keys.some(
      (key) =>
        !Object.hasOwn(answers, key) || !['yes', 'no', 'unsure'].includes(answers[key])
    )
  ) {
    throw new ValidationError(
      'Complete all seven screening questions for this donation.',
      [{ field: 'screening', message: 'requires all seven yes, no or unsure answers' }]
    );
  }
  if (answers.well === 'no' || answers.recent_donation === 'yes') {
    throw new ConflictError(
      'Wait before offering blood: recover from illness and complete the waiting period after any recent whole-blood donation.'
    );
  }
  return keys.some((key) => answers[key] !== SAFE_ANSWERS[key]) ? 'review' : 'ready';
}
module.exports = { assessScreening };
