/** The files that the project keeps for a part: [{ name, bytes }]. */
export const filesOf = data => data ? JSON.parse(new TextDecoder().decode(data)).map(({ name, content }) => ({ name, bytes: Uint8Array.from(atob(content), letter => letter.charCodeAt(0)) })) : [];
