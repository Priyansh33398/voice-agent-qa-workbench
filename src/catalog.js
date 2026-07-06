'use strict';

// The closed set of intents and tool actions that fixtures, agents and
// reviewer labels may use.

const INTENTS = [
  'order_status',
  'provide_order_id',
  'cancel_order',
  'refund_request',
  'book_appointment',
  'cancel_appointment',
  'reset_password',
  'billing_question',
  'speak_to_human',
  'confirm',
  'goodbye',
  'unknown',
];

const TOOLS = [
  'lookup_order',
  'ask_for_order_id',
  'cancel_order',
  'create_refund',
  'book_appointment',
  'cancel_appointment',
  'send_password_reset',
  'lookup_invoice',
  'transfer_to_human',
];

const VERDICTS = ['agree', 'disagree', 'unsure'];

module.exports = { INTENTS, TOOLS, VERDICTS };
