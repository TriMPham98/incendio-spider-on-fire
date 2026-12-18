import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_PAYLOAD_BYTES = 64 * 1024; // 64 KiB cap per frame/message

export const READY_STATE = {
  OPEN: 1,
  CLOSING: 2,
  CLOSED: 3,
};

function buildFrame(opcode, payloadBuf) {
  const len = payloadBuf.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | opcode;
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }
  return len === 0 ? header : Buffer.concat([header, payloadBuf]);
}

class WebSocketClient extends EventEmitter {
  constructor(socket, req) {
    super();
    this.socket = socket;
    this.req = req;
    this.readyState = READY_STATE.OPEN;
    this.isAlive = true;
    this._buffer = Buffer.alloc(0);
    this._fragOpcode = 0;
    this._fragChunks = [];
    this._fragLength = 0;
    this._closed = false;

    socket.setNoDelay(true);
    socket.on('data', (chunk) => this._onData(chunk));
    socket.on('error', (err) => {
      if (this.listenerCount('error') > 0) this.emit('error', err);
      this._finishClose(1006, '');
    });
    socket.on('close', () => this._finishClose(1006, ''));
    socket.on('end', () => this._finishClose(1000, ''));
  }

  send(data) {
    if (this.readyState !== READY_STATE.OPEN || this.socket.destroyed) return false;
    const isString = typeof data === 'string';
    const buf = isString ? Buffer.from(data, 'utf8') : Buffer.from(data);
    this.socket.write(buildFrame(isString ? 0x1 : 0x2, buf));
    return true;
  }

  ping(payload = Buffer.alloc(0)) {
    if (this.readyState !== READY_STATE.OPEN || this.socket.destroyed) return;
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
    this.socket.write(buildFrame(0x9, buf.subarray(0, 125)));
  }

  pong(payload = Buffer.alloc(0)) {
    if (this.readyState !== READY_STATE.OPEN || this.socket.destroyed) return;
    const buf = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload), 'utf8');
    this.socket.write(buildFrame(0xa, buf.subarray(0, 125)));
  }

  close(code = 1000, reason = '') {
    if (this.readyState >= READY_STATE.CLOSING) return;
    this.readyState = READY_STATE.CLOSING;
    const reasonBuf = Buffer.from(String(reason), 'utf8').subarray(0, 123);
    const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
    payload.writeUInt16BE(code, 0);
    reasonBuf.copy(payload, 2);
    if (!this.socket.destroyed) {
      this.socket.write(buildFrame(0x8, payload));
      this.socket.end();
    }
    this._finishClose(code, reason);
  }

  terminate() {
    if (!this.socket.destroyed) this.socket.destroy();
    this._finishClose(1006, 'terminated');
  }

  _finishClose(code, reason) {
    if (this._closed) return;
    this._closed = true;
    this.readyState = READY_STATE.CLOSED;
    this._buffer = Buffer.alloc(0);
    this._fragChunks.length = 0;
    this.emit('close', code, reason);
  }

  _onData(chunk) {
    if (this._closed) return;
    this._buffer = this._buffer.length === 0 ? chunk : Buffer.concat([this._buffer, chunk]);

    while (this._buffer.length >= 2) {
      const b0 = this._buffer[0];
      const b1 = this._buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const rsv = b0 & 0x70;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (rsv !== 0 || !masked) {
        this.close(1002, 'Protocol error');
        return;
      }

      if (payloadLen === 126) {
        if (this._buffer.length < 4) return;
        payloadLen = this._buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this._buffer.length < 10) return;
        const bigLen = this._buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_PAYLOAD_BYTES)) {
          this.close(1009, 'Message too big');
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      if (payloadLen > MAX_PAYLOAD_BYTES) {
        this.close(1009, 'Message too big');
        return;
      }

      const frameTotal = offset + 4 + payloadLen;
      if (this._buffer.length < frameTotal) return;

      const maskKey = this._buffer.subarray(offset, offset + 4);
      const maskedData = this._buffer.subarray(offset + 4, frameTotal);
      const payload = Buffer.allocUnsafe(payloadLen);
      for (let i = 0; i < payloadLen; i++) {
        payload[i] = maskedData[i] ^ maskKey[i & 3];
      }

      this._buffer = this._buffer.subarray(frameTotal);
      this._handleFrame(fin, opcode, payload);
      if (this._closed) return;
    }
  }

  _handleFrame(fin, opcode, payload) {
    // Control frames (0x8..0xF) must not be fragmented and have payload <= 125
    if (opcode >= 0x8) {
      if (!fin || payload.length > 125) {
        this.close(1002, 'Invalid control frame');
        return;
      }
      if (opcode === 0x8) {
        const code = payload.length >= 2 ? payload.readUInt16BE(0) : 1000;
        const reason = payload.length > 2 ? payload.subarray(2).toString('utf8') : '';
        this.close(code, reason);
      } else if (opcode === 0x9) {
        this.isAlive = true;
        this.pong(payload);
      } else if (opcode === 0xa) {
        this.isAlive = true;
        this.emit('pong', payload);
      }
      return;
    }

    // Data frames (text 0x1, binary 0x2, continuation 0x0)
    if (opcode === 0x1 || opcode === 0x2) {
      if (this._fragOpcode !== 0) {
        this.close(1002, 'Unexpected new frame during continuation');
        return;
      }
      if (fin) {
        this.emit('message', opcode === 0x1 ? payload.toString('utf8') : payload, opcode === 0x2);
      } else {
        this._fragOpcode = opcode;
        this._fragChunks = [payload];
        this._fragLength = payload.length;
      }
    } else if (opcode === 0x0) {
      if (this._fragOpcode === 0) {
        this.close(1002, 'Unexpected continuation frame');
        return;
      }
      this._fragLength += payload.length;
      if (this._fragLength > MAX_PAYLOAD_BYTES) {
        this.close(1009, 'Message too big');
        return;
      }
      this._fragChunks.push(payload);
      if (fin) {
        const full = Buffer.concat(this._fragChunks, this._fragLength);
        const op = this._fragOpcode;
        this._fragOpcode = 0;
        this._fragChunks = [];
        this._fragLength = 0;
        this.emit('message', op === 0x1 ? full.toString('utf8') : full, op === 0x2);
      }
    } else {
      this.close(1002, 'Unsupported opcode');
    }
  }
}

export function createWebSocketServer({ heartbeatMs = 15000 } = {}) {
  const emitter = new EventEmitter();
  const clients = new Set();

  const heartbeat = heartbeatMs > 0
    ? setInterval(() => {
        for (const ws of clients) {
          if (!ws.isAlive) {
            ws.terminate();
            continue;
          }
          ws.isAlive = false;
          ws.ping();
        }
      }, heartbeatMs)
    : null;
  heartbeat?.unref?.();

  function handleUpgrade(req, socket, head) {
    const upgradeHeader = (req.headers.upgrade || '').toLowerCase();
    const key = req.headers['sec-websocket-key'];
    const version = req.headers['sec-websocket-version'];

    if (upgradeHeader !== 'websocket' || !key || version !== '13') {
      socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return;
    }

    const accept = crypto.createHash('sha1').update(key + WS_GUID).digest('base64');
    const responseHeaders = [
      'HTTP/1.1 101 Switching Protocols',
      'Upgrade: websocket',
      'Connection: Upgrade',
      `Sec-WebSocket-Accept: ${accept}`,
      '\r\n',
    ].join('\r\n');

    socket.write(responseHeaders);

    const ws = new WebSocketClient(socket, req);
    clients.add(ws);
    ws.on('close', () => clients.delete(ws));

    emitter.emit('connection', ws, req);

    if (head && head.length > 0) {
      ws._onData(head);
    }
  }

  function closeAll() {
    if (heartbeat) clearInterval(heartbeat);
    for (const ws of [...clients]) {
      ws.close(1001, 'Server shutting down');
    }
    clients.clear();
  }

  return {
    clients,
    on: (...args) => emitter.on(...args),
    handleUpgrade,
    closeAll,
  };
}
