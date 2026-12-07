export default {
    name: 'exception-test',
    async start() {
        const error = new RangeError('canary');
        if (process.argv[3] === 'rejection') {
            void Promise.reject(error);
            return;
        }
        throw error;
    },
};
