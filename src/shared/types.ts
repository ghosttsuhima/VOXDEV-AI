export type AppMode = "plan" | "agent";

export interface Project {
  id: string;
  name: string;
  path: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: number;
}