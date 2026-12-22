import 'vue';

// Standard HTML and SVG attributes that are missing in the types of Vue
declare module 'vue' {
    interface AriaAttributes {
        'aria-description'?: string;
    }

    interface HTMLAttributes {
        popover?: '' | 'auto' | 'manual' | 'hint';
    }

    interface SourceHTMLAttributes {
        width?: number | string;
        height?: number | string;
    }

    interface SVGAttributes {
        'mask-type'?: 'alpha' | 'luminance';
    }
}
