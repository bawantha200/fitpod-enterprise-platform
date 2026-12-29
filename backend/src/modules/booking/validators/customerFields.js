const { body, query } = require('express-validator');
const validateRequest = require('../../../shared/http/validateRequest');

// Validate the parsed shape before trim or string coercion. Value validation
// stays with the endpoint, including legacy and two-round authorizations.
function fields(chain, allowed, lists = []) {
  return chain().custom(value => {
    if (value === undefined) return true;
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    return Object.entries(value).every(([name, item]) => {
      if (!allowed.includes(name)) return false;
      if (lists.includes(name)) return Array.isArray(item) && item.every(id => typeof id === 'string');
      return item === null || typeof item !== 'object';
    });
  }).withMessage('Unsupported booking request field or structure.');
}

const requestFields = ({ payload = [], lists, params = [] } = {}) => [
  fields(body, payload, lists), fields(query, params), validateRequest,
];

const slot = ['podId', 'durationId', 'startTime'];
module.exports = {
  empty: requestFields(),
  durations: requestFields({ params: ['date', 'includeOptions', 'podId'] }),
  availability: requestFields({ params: ['date', 'podId', 'durationId'] }),
  checkout: requestFields({ payload: ['channel', 'phone'] }),
  paymentStatus: requestFields({ params: ['orderId'] }),
  solo: requestFields({ payload: [...slot, 'bookingType', 'selectionKey'] }),
  group: requestFields({
    payload: [...slot, 'selectionKey', 'inviteeCustomerProfileIds', 'requestKey', 'amountCents'],
    lists: ['inviteeCustomerProfileIds'],
  }),
  eligibility: requestFields({
    payload: [...slot, 'participantCount', 'selectedCount', 'selectedFriendIds'],
    lists: ['selectedFriendIds'],
  }),
  response: requestFields({ payload: ['response', 'round', 'amountCents'] }),
};
