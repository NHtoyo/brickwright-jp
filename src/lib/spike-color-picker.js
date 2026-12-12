const PATCH_KEY = '__brickwrightSpikeColorPickerInstalled';

const COLORS = [
    {value: 'magenta', key: 'pink', fill: '#ec008c'},
    {value: 'blue', key: 'blue', fill: '#009fe3'},
    {value: 'cyan', key: 'cyan', fill: '#80e5ef'},
    {value: 'green', key: 'green', fill: '#00b54a'},
    {value: 'yellow', key: 'yellow', fill: '#ffe36e'},
    {value: 'red', key: 'red', fill: '#ff1010'},
    {value: 'white', key: 'white', fill: '#ffffff'},
    {value: 'black', key: 'black', fill: '#000000'},
    {value: 'none', key: 'none', fill: '#ffffff', noColor: true}
];

const LABELS = {
    en: {
        pink: 'Pink',
        blue: 'Blue',
        cyan: 'Light blue',
        green: 'Green',
        yellow: 'Yellow',
        red: 'Red',
        white: 'White',
        black: 'Black',
        none: 'No color'
    },
    ja: {
        pink: 'ピンク',
        blue: '青',
        cyan: '水色',
        green: '緑',
        yellow: '黄色',
        red: '赤',
        white: '白',
        black: '黒',
        none: '色なし'
    }
};

const getLanguage = ScratchBlocks => {
    const provider = ScratchBlocks.brickwrightSpikeColorLanguageProvider;
    if (typeof provider === 'function') {
        try {
            const language = String(provider() || '').toLowerCase();
            if (language) return language.startsWith('ja') ? 'ja' : 'en';
        } catch (error) {
            // A transient locale lookup must not prevent editing the field.
        }
    }
    if (typeof document !== 'undefined' && document.documentElement.lang.toLowerCase().startsWith('ja')) return 'ja';
    return 'en';
};

const isSpikeColorField = field => {
    if (!field || field.name !== 'COLOR') return false;
    let block = field.sourceBlock_;
    while (block) {
        if (block.type === 'spikeprime_isColor' || block.type === 'spikeprime_whenColor') return true;
        block = block.parentBlock_;
    }
    return false;
};

const selectColor = (ScratchBlocks, dropdown, field, value) => {
    const validated = typeof field.callValidator === 'function' ? field.callValidator(value) : value;
    if (validated === null) return;
    const previousGroup = ScratchBlocks.Events.getGroup();
    if (!previousGroup) ScratchBlocks.Events.setGroup(true);
    try {
        field.setValue(validated);
    } finally {
        if (!previousGroup) ScratchBlocks.Events.setGroup(false);
        dropdown.hide();
    }
};

const openColorPicker = (ScratchBlocks, field) => {
    const language = getLanguage(ScratchBlocks);
    const labels = LABELS[language];
    const dropdown = ScratchBlocks.DropDownDiv;
    dropdown.hideWithoutAnimation();
    dropdown.clearContent();

    const root = document.createElement('div');
    root.className = 'bw-spike-color-picker';
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', language === 'ja' ? '色を選択' : 'Choose a color');
    const selected = String(field.getValue()).toLowerCase();

    COLORS.forEach(color => {
        const label = labels[color.key];
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'bw-spike-color-picker__swatch';
        button.dataset.color = color.value;
        button.setAttribute('aria-label', label);
        button.setAttribute('title', label);
        button.setAttribute('aria-pressed', String(selected === color.value));
        button.addEventListener('click', () => selectColor(ScratchBlocks, dropdown, field, color.value));

        const circle = document.createElement('span');
        circle.className = 'bw-spike-color-picker__circle';
        circle.style.backgroundColor = color.fill;
        if (color.noColor) {
            circle.classList.add('is-no-color');
            circle.setAttribute('aria-hidden', 'true');
        }
        button.appendChild(circle);
        root.appendChild(button);
    });

    root.addEventListener('keydown', event => {
        if (event.key === 'Escape') dropdown.hide();
    });
    dropdown.getContentDiv().appendChild(root);
    dropdown.setColour('#187f8e', '#0c6572');
    dropdown.setCategory('spikeprime-color-picker');
    const block = field.sourceBlock_;
    dropdown.setBoundsElement(block.workspace.getParentSvg().parentNode);
    const size = field.getSize();
    const scale = block.workspace.scale;
    const position = field.fieldGroup_.getBoundingClientRect();
    const primaryX = position.left + ((size.width * scale) / 2);
    const primaryY = position.top + (size.height * scale);
    dropdown.show(field, primaryX, primaryY, primaryX, position.top, field.onHide.bind(field));
    field.dropDownOpen_ = true;
    const selectedButton = root.querySelector('[aria-pressed="true"]');
    (selectedButton || root.firstElementChild).focus();
    return true;
};

export const installSpikeColorPicker = ScratchBlocks => {
    const prototype = ScratchBlocks && ScratchBlocks.FieldDropdown && ScratchBlocks.FieldDropdown.prototype;
    if (!prototype || prototype[PATCH_KEY]) return;
    const original = prototype.showEditor_;
    prototype.showEditor_ = function (...args) {
        if (isSpikeColorField(this) && openColorPicker(ScratchBlocks, this)) return;
        return original.apply(this, args);
    };
    prototype[PATCH_KEY] = original;
};

export const setSpikeColorLanguageProvider = (ScratchBlocks, provider) => {
    if (ScratchBlocks) ScratchBlocks.brickwrightSpikeColorLanguageProvider = provider;
};
