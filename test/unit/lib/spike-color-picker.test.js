import {
    installSpikeColorPicker,
    setSpikeColorLanguageProvider
} from '../../../src/lib/spike-color-picker';

const makeBlocks = () => {
    const content = document.createElement('div');
    const dropdown = {
        hideWithoutAnimation: jest.fn(),
        clearContent: jest.fn(() => content.replaceChildren()),
        getContentDiv: () => content,
        setColour: jest.fn(),
        setCategory: jest.fn(),
        setBoundsElement: jest.fn(),
        show: jest.fn(),
        hide: jest.fn()
    };
    const blocks = {
        DropDownDiv: dropdown,
        Events: {
            getGroup: jest.fn(() => null),
            setGroup: jest.fn()
        }
    };
    class FieldDropdown {
        constructor (name, sourceBlock, options = [], value = 'red') {
            this.name = name;
            this.sourceBlock_ = sourceBlock;
            this.options = options;
            this.value = value;
            this.fieldGroup_ = {getBoundingClientRect: () => ({left: 10, top: 20})};
        }

        getOptions () {
            return this.options;
        }

        getValue () {
            return this.value;
        }

        setValue (value) {
            this.value = value;
        }

        getSize () {
            return {width: 40, height: 20};
        }

        onHide () {}

        showEditor_ () {
            this.originalCalled = true;
        }
    }
    blocks.FieldDropdown = FieldDropdown;
    const workspace = {scale: 1, getParentSvg: () => ({parentNode: document.body})};
    const colorBlock = {type: 'spikeprime_isColor', workspace};
    return {blocks, content, dropdown, colorBlock};
};

describe('SPIKE color dropdown', () => {
    test('shows the nine color swatches as an accessible 3 by 3 picker and commits selection', () => {
        const {blocks, content, dropdown, colorBlock} = makeBlocks();
        installSpikeColorPicker(blocks);
        setSpikeColorLanguageProvider(blocks, () => 'ja-JP');
        const colorMenuShadow = {type: 'spikeprime_COLOR', parentBlock_: colorBlock, workspace: colorBlock.workspace};
        const field = new blocks.FieldDropdown('COLOR', colorMenuShadow, [], 'red');

        field.showEditor_();

        const picker = content.querySelector('.bw-spike-color-picker');
        expect(picker).not.toBeNull();
        expect(picker.getAttribute('aria-label')).toBe('色を選択');
        const buttons = Array.from(picker.querySelectorAll('button'));
        expect(buttons.map(button => button.dataset.color)).toEqual([
            'magenta', 'blue', 'cyan', 'green', 'yellow', 'red', 'white', 'black', 'none'
        ]);
        expect(buttons.map(button => button.getAttribute('aria-label'))).toEqual([
            'ピンク', '青', '水色', '緑', '黄色', '赤', '白', '黒', '色なし'
        ]);
        expect(buttons[8].querySelector('.is-no-color')).not.toBeNull();
        expect(buttons[5].getAttribute('aria-pressed')).toBe('true');
        buttons[2].click();
        expect(field.getValue()).toBe('cyan');
        expect(dropdown.hide).toHaveBeenCalledTimes(1);
        expect(blocks.Events.setGroup).toHaveBeenNthCalledWith(1, true);
        expect(blocks.Events.setGroup).toHaveBeenNthCalledWith(2, false);
    });

    test('handles the color hat block and preserves unrelated dropdowns', () => {
        const {blocks, colorBlock} = makeBlocks();
        installSpikeColorPicker(blocks);
        const field = new blocks.FieldDropdown('COLOR', {...colorBlock, type: 'spikeprime_whenColor'});
        field.showEditor_();
        expect(field.originalCalled).toBeUndefined();

        const options = [['A', 'A'], ['B', 'B']];
        const portField = new blocks.FieldDropdown('PORT', colorBlock, options);
        portField.showEditor_();
        expect(portField.originalCalled).toBe(true);
        const scratchColorField = new blocks.FieldDropdown('COLOR', {...colorBlock, type: 'motion_movesteps'}, options);
        scratchColorField.showEditor_();
        expect(scratchColorField.originalCalled).toBe(true);
    });
});
