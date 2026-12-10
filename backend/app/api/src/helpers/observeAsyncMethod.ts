type AsyncMethodDecorator<Result> = <This, Args extends unknown[], T extends Result>(
    target: object,
    key: string | symbol,
    descriptor: TypedPropertyDescriptor<(this: This, ...args: Args) => Promise<T>>,
) => void;

/** Wrap an async method at its call boundary, forwarding its receiver, arguments and result. */
export function observeAsyncMethod<Result>(
    observe: <T extends Result>(run: () => Promise<T>) => Promise<T>,
): AsyncMethodDecorator<Result> {
    return (_target, _key, descriptor): void => {
        const method = descriptor.value!;
        descriptor.value = function (...args) {
            return observe(() => method.apply(this, args));
        };
    };
}
