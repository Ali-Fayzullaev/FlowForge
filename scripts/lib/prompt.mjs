// Интерактивный ввод с поддержкой скрытого пароля.
import { createInterface } from "node:readline";
import { stdin, stdout } from "node:process";

export function ask(question) {
  const rl = createInterface({ input: stdin, output: stdout });
  return new Promise((done) =>
    rl.question(question, (answer) => {
      rl.close();
      done(answer.trim());
    }),
  );
}

export function askHidden(question) {
  if (!stdin.isTTY) return ask(question);
  return new Promise((done) => {
    stdout.write(question);
    let value = "";
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    const onData = (char) => {
      switch (char) {
        case "\r":
        case "\n":
        case "\u0004":
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off("data", onData);
          stdout.write("\n");
          done(value);
          break;
        case "\u0003":
          stdout.write("\n");
          process.exit(130);
          break;
        case "\u007f":
        case "\b":
          value = value.slice(0, -1);
          break;
        default:
          value += char;
      }
    };
    stdin.on("data", onData);
  });
}
