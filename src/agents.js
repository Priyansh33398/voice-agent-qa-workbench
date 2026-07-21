'use strict';

// The demo agents. An agent reads what the caller said, finds the first rule that
// matches, and returns { intent, tool, args }.
//
// There is no AI model and nothing random here, so the same words always give the
// same answer. Any difference between two runs comes from the agent version.

const RULES = {
  goodbye: { intent: 'goodbye', matches: /\b(bye|goodbye)\b/i },
  confirm: { intent: 'confirm', matches: /^(yes|yeah|sure|go ahead)\b/i },
  askForHuman: { intent: 'speak_to_human', matches: /\b(real person|human|manager|representative)\b/i },
  refund: { intent: 'refund_request', matches: /\brefund\b/i },
  refundOrMoneyBack: { intent: 'refund_request', matches: /\b(refund|money back)\b/i },
  cancelOrder: { intent: 'cancel_order', matches: /\bcancel\b.*\border\b/i },
  cancelAnything: { intent: 'cancel_order', matches: /\bcancel\b/i, unless: /\bdon't want to cancel\b/i },
  cancelAppointment: { intent: 'cancel_appointment', matches: /\bcancel\b.*\b(appointment|visit)\b/i },
  bookAppointment: { intent: 'book_appointment', matches: /\b(book|schedule)\b/i },
  password: { intent: 'reset_password', matches: /\b(password|log in)\b/i },
  billing: { intent: 'billing_question', matches: /\b(invoice|charged|bill)\b/i },
  orderStatus: { intent: 'order_status', matches: /\border\b/i },
};

// Rules are tried from top to bottom, so their order matters.
const AGENTS = [
  {
    version: '1.0.0',
    notes: 'Baseline: keyword rules and typed order numbers only.',
    understandsSpokenDigits: false,
    remembersOrder: false,
    rules: [
      RULES.goodbye,
      RULES.cancelAppointment,
      RULES.cancelOrder,
      RULES.refund,
      RULES.bookAppointment,
      RULES.password,
      RULES.billing,
      RULES.orderStatus,
      RULES.askForHuman,
      RULES.confirm,
    ],
  },
  {
    version: '1.1.0',
    notes: 'Understands spoken digits, remembers the order number, and puts requests for a person first.',
    understandsSpokenDigits: true,
    remembersOrder: true,
    rules: [
      RULES.askForHuman,
      RULES.goodbye,
      RULES.cancelAppointment,
      RULES.cancelOrder,
      RULES.refund,
      RULES.bookAppointment,
      RULES.password,
      RULES.billing,
      RULES.orderStatus,
      RULES.confirm,
    ],
  },
  {
    version: '1.2.0',
    notes: 'Handles "money back" and "don\'t want to cancel". Its broader cancel rule also catches appointments, a planted regression.',
    understandsSpokenDigits: true,
    remembersOrder: true,
    rules: [
      RULES.askForHuman,
      RULES.goodbye,
      RULES.cancelAnything, // The planted mistake: this runs before cancelAppointment.
      RULES.cancelAppointment,
      RULES.refundOrMoneyBack,
      RULES.bookAppointment,
      RULES.password,
      RULES.billing,
      RULES.orderStatus,
      RULES.confirm,
    ],
  },
];

const TOOL_FOR_INTENT = {
  order_status: 'lookup_order',
  provide_order_id: 'lookup_order',
  cancel_order: 'cancel_order',
  refund_request: 'create_refund',
  book_appointment: 'book_appointment',
  cancel_appointment: 'cancel_appointment',
  reset_password: 'send_password_reset',
  billing_question: 'lookup_invoice',
  speak_to_human: 'transfer_to_human',
};

const NEEDS_ORDER_ID = ['order_status', 'provide_order_id', 'cancel_order', 'refund_request'];

const DIGIT_WORDS = {
  zero: '0', oh: '0', one: '1', two: '2', three: '3', four: '4',
  five: '5', six: '6', seven: '7', eight: '8', nine: '9',
};

function findTypedOrderId(text) {
  const match = text.match(/\b\d{5}\b/);
  return match ? match[0] : null;
}

// Speech-to-text can write an order number as words. This turns
// "track seven seven oh one four" into "77014" and searches that.
function findSpokenOrderId(text) {
  const words = text.toLowerCase().split(/[^a-z]+/);
  const digits = words.map((word) => DIGIT_WORDS[word] || ' ').join('');
  return findTypedOrderId(digits);
}

function findOrderId(agent, text) {
  const typed = findTypedOrderId(text);
  if (typed || !agent.understandsSpokenDigits) return typed;
  return findSpokenOrderId(text);
}

function findIntent(agent, text, orderId) {
  const rule = agent.rules.find(({ matches, unless }) => (
    matches.test(text) && !(unless && unless.test(text))
  ));
  const intent = rule ? rule.intent : 'unknown';

  // "Sure, it's 12906" is the caller giving an order number, not just agreeing.
  const onlyGaveNumber = orderId && (intent === 'unknown' || intent === 'confirm');
  return onlyGaveNumber ? 'provide_order_id' : intent;
}

// Starts one call and returns a function that answers each caller turn in order.
// The order number is remembered for this call only.
function startCall(agent) {
  let rememberedOrderId = null;

  return function answer(text) {
    let orderId = findOrderId(agent, text);
    const intent = findIntent(agent, text, orderId);

    if (orderId) rememberedOrderId = orderId;
    if (!orderId && agent.remembersOrder) orderId = rememberedOrderId;

    if (!NEEDS_ORDER_ID.includes(intent)) {
      return { intent, tool: TOOL_FOR_INTENT[intent] || null, args: {} };
    }
    if (!orderId) {
      return { intent, tool: 'ask_for_order_id', args: {} };
    }
    return { intent, tool: TOOL_FOR_INTENT[intent], args: { orderId } };
  };
}

function listAgents() {
  return AGENTS.map(({ version, notes }) => ({ version, notes }));
}

function getAgent(version) {
  return AGENTS.find((agent) => agent.version === version) || null;
}

module.exports = { listAgents, getAgent, startCall, findSpokenOrderId };
