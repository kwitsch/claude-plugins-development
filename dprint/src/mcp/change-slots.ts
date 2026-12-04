const MAX_ACTIVE_CHANGES = 8;

const MAX_WAITING_CHANGES = 1000;

const MAX_CHANGED_BYTES = 1024 * 1024;

let activeChanges = 0;

const waitingChanges: Array<() => void> = [];

export function overCap(bytes: number, fp: string) {
  if (bytes <= MAX_CHANGED_BYTES) {
    return false;
  }

  process.stderr.write(`[dprint-hooks] format skipped (over ${MAX_CHANGED_BYTES} bytes): ${fp}\n`);

  return true;
}

export async function acquireChangeSlot(fp: string) {
  if (activeChanges < MAX_ACTIVE_CHANGES) {
    activeChanges++;
  } else if (waitingChanges.length >= MAX_WAITING_CHANGES) {
    process.stderr.write(`[dprint-hooks] file_changed dropped (${MAX_WAITING_CHANGES} waiting): ${fp}\n`);

    return false;
  } else {
    await new Promise<void>((wake) => {
      waitingChanges.push(wake);
    });
  }

  return true;
}

export function releaseChangeSlot() {
  const next = waitingChanges.shift();

  if (next) {
    next();
  } else {
    activeChanges--;
  }
}
