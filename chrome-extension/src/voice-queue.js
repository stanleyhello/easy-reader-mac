export class VoiceQueue {
  #worker = null;
  #nextId = 0;
  #active = null;
  #waiting = null;
  ready = false;

  synthesize(text, voice) {
    this.discardWaiting();
    return new Promise((resolve, reject) => {
      this.#waiting = { id: ++this.#nextId, text, voice, resolve, reject };
      this.#dispatch();
    });
  }

  discardWaiting() {
    this.#waiting?.resolve(null);
    this.#waiting = null;
  }

  #dispatch() {
    if (this.#active || !this.#waiting) return;
    this.#active = this.#waiting;
    this.#waiting = null;
    try {
      if (!this.#worker) {
        this.#worker = new Worker("tts.worker.js", { type: "module" });
        this.#worker.onmessage = ({ data }) => this.#complete(data);
        this.#worker.onerror = (event) => this.#fail(event.message);
        this.#worker.onmessageerror = () => this.#fail("The voice worker could not return audio.");
      }
      const { id, text, voice } = this.#active;
      this.#worker.postMessage({ id, text, voice });
    } catch (error) {
      this.#fail(error.message);
    }
  }

  #complete({ id, wav, error }) {
    if (id !== this.#active?.id) return;
    const job = this.#active;
    this.#active = null;
    if (error) {
      job.reject(new Error(error));
    } else {
      this.ready = true;
      job.resolve(wav);
    }
    this.#dispatch();
  }

  #fail(message) {
    this.#worker?.terminate();
    this.#worker = null;
    this.ready = false;
    this.#active?.reject(new Error(message));
    this.#active = null;
    this.#dispatch();
  }
}
