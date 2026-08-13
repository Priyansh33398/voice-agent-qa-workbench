'use strict';

// The only intents, tools and verdicts this project knows. The sample calls, the
// agents and the reviewer labels all pick from these lists.

// What the caller wants.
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

// What the agent can do about it.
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

// What a reviewer can say about an expected result.
const VERDICTS = ['agree', 'disagree', 'unsure'];

module.exports = { INTENTS, TOOLS, VERDICTS };
