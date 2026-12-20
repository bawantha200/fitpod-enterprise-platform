const repository = require("../repositories/friendRepository");
const { apiResponse } = require("../../../shared/http/apiResponse");

const handle = (message, operation, statusCode = 200) => async (req, res, next) => {
  try {
    const data = await operation(req);
    return res.status(statusCode).json(apiResponse(true, message, data));
  } catch (error) {
    if (error.statusCode) {
      return res.status(error.statusCode).json(apiResponse(false, error.message, null));
    }
    return next(error);
  }
};

module.exports = {
  search: handle("Customers fetched successfully", req => repository.searchCustomers(req.user.id, String(req.query.query || "").trim())),
  send: handle("Friend request sent", req => repository.sendRequest(req.user.id, req.params.receiverUserId), 201),
  received: handle("Received requests fetched successfully", req => repository.listRequests(req.user.id, "received")),
  sent: handle("Sent requests fetched successfully", req => repository.listRequests(req.user.id, "sent")),
  accept: handle("Friend request accepted", req => repository.transitionRequest(req.user.id, req.params.requestId, "accept")),
  reject: handle("Friend request rejected", req => repository.transitionRequest(req.user.id, req.params.requestId, "reject")),
  cancel: handle("Friend request cancelled", req => repository.transitionRequest(req.user.id, req.params.requestId, "cancel")),
  friends: handle("Friends fetched successfully", req => repository.listFriends(req.user.id)),
  remove: handle("Friend removed", req => repository.transitionRequest(req.user.id, req.params.requestId, "remove")),
};
