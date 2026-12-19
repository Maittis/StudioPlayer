// Capture uncompressed, discrete input channels without monitoring into the speakers.
class Capture extends AudioWorkletProcessor {
  constructor() {
    super();
    this.offset = 0;
    this.port.onmessage = () => {
      this.flush();
      this.port.postMessage(null);
      this.done = true;
    };
  }
  flush() {
    if (!this.offset) return;
    const chunk = this.buffers.map((channel) => channel.slice(0, this.offset));
    this.port.postMessage(
      chunk,
      chunk.map((data) => data.buffer),
    );
    this.offset = 0;
  }
  process([channels]) {
    if (this.done) return false;
    if (!channels.length) return true;
    if (!this.buffers)
      this.buffers = channels.map(() => new Float32Array(4096));
    if (this.offset + channels[0].length > 4096) this.flush();
    this.buffers.forEach((buffer, i) => {
      if (channels[i]) buffer.set(channels[i], this.offset);
      else buffer.fill(0, this.offset, this.offset + channels[0].length);
    });
    this.offset += channels[0].length;
    return true;
  }
}
registerProcessor("capture", Capture);
