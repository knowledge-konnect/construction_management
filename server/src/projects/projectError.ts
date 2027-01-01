/** An error the route sends to the user as it is. */
export const projectError = (message: string, statusCode: number) => Object.assign(new Error(message), { statusCode });
