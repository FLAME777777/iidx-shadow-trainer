interface Sample {
  offset: number;
  rtt: number;
}

/** サーバーの時計と、手元の時計のずれを測る。往復がいちばん速かったときの値ほど正確なので、それを使う */
export class ServerClock {
  private samples: Sample[] = [];

  /** sentAt・receivedAt は手元の時計、serverNow は返事を出したときのサーバーの時計 */
  add(sentAt: number, serverNow: number, receivedAt: number): void {
    const rtt = receivedAt - sentAt;
    if (!(rtt >= 0)) return;
    this.samples = [...this.samples, { offset: serverNow - (sentAt + receivedAt) / 2, rtt }].slice(-20);
  }

  private get best(): Sample | null {
    return this.samples.reduce<Sample | null>((b, s) => (b && b.rtt <= s.rtt ? b : s), null);
  }

  get rttMs(): number | null {
    return this.best?.rtt ?? null;
  }

  /** ずれの見積もりが外れうる最大の幅（往復の半分） */
  get errorMs(): number | null {
    return this.best ? this.best.rtt / 2 : null;
  }

  toLocal(serverMs: number): number {
    return serverMs - (this.best?.offset ?? 0);
  }
}
