/** Build a versioned offline cache from public static output. */
export declare function buildOffline(directory?: string): { hash: string; files: string[] }
/** Compare the PWA shell and its assets without writing to the directory. Throws on mismatch. */
export declare function verifyOffline(directory?: string): { hash: string; files: string[] }
