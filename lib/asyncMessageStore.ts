export interface QueuedMessage {
  userId: string;
  reply: string;
  timestamp: number;
}

// In-memory array to simulate a message queue bridging the incoming webhook and the UI polling
const messageQueue: QueuedMessage[] = [];

export function pushMessage(userId: string, reply: string) {
  messageQueue.push({ userId, reply, timestamp: Date.now() });
}

export function popMessagesForUser(userId: string): string[] {
  // Extract all messages for this user
  const userMessages = messageQueue.filter((m) => m.userId === userId);
  
  // Remove them from the queue
  for (let i = messageQueue.length - 1; i >= 0; i--) {
    if (messageQueue[i].userId === userId) {
      messageQueue.splice(i, 1);
    }
  }

  // Return just the text content, sorted by time
  return userMessages.sort((a, b) => a.timestamp - b.timestamp).map((m) => m.reply);
}
