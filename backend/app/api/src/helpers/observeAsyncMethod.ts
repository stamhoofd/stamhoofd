/** Wrap an async method at its call boundary, forwarding its receiver, arguments and result. */
export function observeAsyncMethod<Result>(
    observe: <T extends Result>(run: () => Promise<T>) => Promise<T>,
) {
    return <This, Args extends unknown[], T extends Result>(
        _target: object,
        _key: string | symbol,
        descriptor: TypedPropertyDescriptor<(this: This, ...args: Args) => Promise<T>>,
    ) => {
        const method = descriptor.value!;
        descriptor.value = function (...args) {
            return observe(() => method.apply(this, args));
        };
    };
}
