const LINE_API = "https://api.line.me/v2/bot";

export type LineTextMessage = {
  type: "text";
  text: string;
};

export class LineClient {
  constructor(private readonly accessToken: string) {}

  async reply(replyToken: string, messages: LineTextMessage[]): Promise<void> {
    await this.post("/message/reply", {
      replyToken,
      messages: messages.slice(0, 5),
    });
  }

  async push(to: string, messages: LineTextMessage[]): Promise<void> {
    await this.post("/message/push", {
      to,
      messages: messages.slice(0, 5),
    });
  }

  async getProfile(userId: string): Promise<{ displayName: string }> {
    const res = await fetch(`${LINE_API}/profile/${userId}`, {
      headers: { Authorization: `Bearer ${this.accessToken}` },
    });
    if (!res.ok) {
      throw new Error(`LINE getProfile failed: ${res.status} ${await res.text()}`);
    }
    return (await res.json()) as { displayName: string };
  }

  async getGroupMemberProfile(
    groupId: string,
    userId: string
  ): Promise<{ displayName: string }> {
    const res = await fetch(
      `${LINE_API}/group/${groupId}/member/${userId}`,
      {
        headers: { Authorization: `Bearer ${this.accessToken}` },
      }
    );
    if (!res.ok) {
      throw new Error(
        `LINE getGroupMemberProfile failed: ${res.status} ${await res.text()}`
      );
    }
    return (await res.json()) as { displayName: string };
  }

  async getGroupSummary(groupId: string): Promise<{ groupName: string }> {
    const res = await fetch(`${LINE_API}/group/${groupId}/summary`, {
      headers: { Authorization: `Bearer ${this.accessToken}` },
    });
    if (!res.ok) {
      throw new Error(
        `LINE getGroupSummary failed: ${res.status} ${await res.text()}`
      );
    }
    return (await res.json()) as { groupName: string };
  }

  private async post(path: string, body: unknown): Promise<void> {
    const res = await fetch(`${LINE_API}${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.accessToken}`,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`LINE API ${path} failed: ${res.status} ${await res.text()}`);
    }
  }
}
