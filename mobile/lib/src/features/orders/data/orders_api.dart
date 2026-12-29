import '../../../core/network/api_client.dart';

/// Typed wrapper over `/orders`, `/chats` and the order chat routes.
///
/// Responses are still `Map<String, dynamic>` here. Each one gains a model as
/// its screen gets built -- or all at once, if you generate the client from
/// the OpenAPI document (see `tool/README.md`). The point of this class is
/// that every path and verb is written down once, checked against
/// `server/src/orders/orders.controller.ts`.
class OrdersApi {
  const OrdersApi(this._client);

  final ApiClient _client;

  // ---------------------------------------------------------------- brand --

  /// `GET /orders/brand` -- the brand's orders.
  Future<Map<String, dynamic>> brandOrders({int page = 1, int limit = 20}) =>
      _client.get<Map<String, dynamic>>(
        '/orders/brand',
        query: {'page': page, 'limit': limit},
      );

  Future<Map<String, dynamic>> brandOrder(String id) =>
      _client.get<Map<String, dynamic>>('/orders/brand/$id');

  Future<Map<String, dynamic>> brandOrderDeliveries(String id) =>
      _client.get<Map<String, dynamic>>('/orders/brand/$id/deliveries');

  /// `POST /orders/checkout` -- creates the order and the Razorpay intent.
  /// Hand the result to `razorpay_flutter`; the existing webhook confirms it,
  /// so the app never marks an order paid itself.
  Future<Map<String, dynamic>> checkout(Map<String, dynamic> body) =>
      _client.post<Map<String, dynamic>>('/orders/checkout', body: body);

  Future<Map<String, dynamic>> resumeCheckout(String id) =>
      _client.post<Map<String, dynamic>>('/orders/$id/resume-checkout');

  /// `POST /orders/:id/brief` -- the brand submits the brief.
  Future<Map<String, dynamic>> submitBrief(
    String id,
    Map<String, dynamic> brief,
  ) => _client.post<Map<String, dynamic>>('/orders/$id/brief', body: brief);

  // -------------------------------------------------------------- creator --

  /// `GET /orders/creator` -- the creator's order list.
  Future<Map<String, dynamic>> creatorOrders({int page = 1, int limit = 20}) =>
      _client.get<Map<String, dynamic>>(
        '/orders/creator',
        query: {'page': page, 'limit': limit},
      );

  Future<Map<String, dynamic>> creatorOrder(String id) =>
      _client.get<Map<String, dynamic>>('/orders/creator/$id');

  Future<Map<String, dynamic>> creatorDeliveries() =>
      _client.get<Map<String, dynamic>>('/orders/creator/deliveries');

  /// `GET /orders/:id/brief` -- readable by both sides of the order.
  Future<Map<String, dynamic>> brief(String id) =>
      _client.get<Map<String, dynamic>>('/orders/$id/brief');

  Future<Map<String, dynamic>> acceptBrief(String id) =>
      _client.post<Map<String, dynamic>>('/orders/$id/brief/accept');

  Future<Map<String, dynamic>> rejectBrief(
    String id,
    Map<String, dynamic> body,
  ) => _client.post<Map<String, dynamic>>(
    '/orders/$id/brief/reject',
    body: body,
  );

  // -------------------------------------------------------------- uploads --

  /// Small files: `POST /orders/:id/deliveries/presign`, then PUT the bytes
  /// straight to S3 with the returned URL.
  Future<Map<String, dynamic>> presignDelivery(
    String id,
    Map<String, dynamic> body,
  ) => _client.post<Map<String, dynamic>>(
    '/orders/$id/deliveries/presign',
    body: body,
  );

  /// Video: the multipart trio. Mobile uploads drop often enough that the
  /// part-by-part flow is the right default for anything over ~10 MB.
  Future<Map<String, dynamic>> createMultipart(
    String id,
    Map<String, dynamic> body,
  ) => _client.post<Map<String, dynamic>>(
    '/orders/$id/deliveries/uploads/multipart/create',
    body: body,
  );

  Future<Map<String, dynamic>> signPart(String id, Map<String, dynamic> body) =>
      _client.post<Map<String, dynamic>>(
        '/orders/$id/deliveries/uploads/multipart/sign-part',
        body: body,
      );

  Future<Map<String, dynamic>> completeMultipart(
    String id,
    Map<String, dynamic> body,
  ) => _client.post<Map<String, dynamic>>(
    '/orders/$id/deliveries/uploads/multipart/complete',
    body: body,
  );

  Future<Map<String, dynamic>> abortMultipart(
    String id,
    Map<String, dynamic> body,
  ) => _client.post<Map<String, dynamic>>(
    '/orders/$id/deliveries/uploads/multipart/abort',
    body: body,
  );

  /// `POST /orders/:id/deliveries` -- registers the uploaded object.
  Future<Map<String, dynamic>> addDelivery(
    String id,
    Map<String, dynamic> body,
  ) => _client.post<Map<String, dynamic>>('/orders/$id/deliveries', body: body);

  Future<Map<String, dynamic>> requestRevision(
    String id,
    Map<String, dynamic> body,
  ) => _client.post<Map<String, dynamic>>(
    '/orders/$id/revisions/request',
    body: body,
  );

  // ----------------------------------------------------------------- chat --

  /// `GET /chats/creator` and `/chats/brand` -- the inbox for each side.
  Future<Map<String, dynamic>> creatorChats() =>
      _client.get<Map<String, dynamic>>('/chats/creator');

  Future<Map<String, dynamic>> brandChats() =>
      _client.get<Map<String, dynamic>>('/chats/brand');

  /// `GET /orders/:id/chat/messages`
  Future<Map<String, dynamic>> messages(String orderId, {int? limit}) =>
      _client.get<Map<String, dynamic>>(
        '/orders/$orderId/chat/messages',
        query: {'limit': ?limit},
      );

  Future<Map<String, dynamic>> sendMessage(
    String orderId,
    Map<String, dynamic> body,
  ) => _client.post<Map<String, dynamic>>(
    '/orders/$orderId/chat/messages',
    body: body,
  );

  Future<void> markRead(String orderId) =>
      _client.post<void>('/orders/$orderId/chat/read');

  /// `GET /orders/:id/chat/state` -- whether the thread is open, and why not.
  Future<Map<String, dynamic>> chatState(String orderId) =>
      _client.get<Map<String, dynamic>>('/orders/$orderId/chat/state');
}
