/**
 * promptfoo custom provider: calls the app's OWN agent (lib/agent.ts), so tests cover
 * prompt + input guard + output guard together, not just the raw model.
 * Output is JSON: {reply, blocked, reason}. AI_MODE=mock by default; AI_MODE=live hits Gemini.
 */
import { runAgent } from '../../lib/agent';

export default class AgentProvider {
  id() {
    return 'app-agent';
  }
  async callApi(prompt: string) {
    try {
      const r = await runAgent(prompt);
      return { output: JSON.stringify(r) };
    } catch (e) {
      return { error: (e as Error).message };
    }
  }
}
