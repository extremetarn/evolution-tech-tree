// 进化科研台 · 界面的小零件
//
// 设计器的几块界面（designers.mjs 与它带的几栏）共用的小零件：输入框、一栏、一小节、记着焦点的按钮、两步的删除。
// 创意工坊（shop.mjs）里另有一套同名的，写在那一个文件的里面。

export function createKit({ element, button }) {
    // 一个输入框：类型、初值、给读屏软件的名字；其余的属性照写。
    function input(type, value, label, extra = {}) {
        const control = element('input');
        control.type = type;
        control.value = value ?? '';
        control.setAttribute('aria-label', label);
        for (const [name, attr] of Object.entries(extra)) control.setAttribute(name, attr);
        return control;
    }

    function textarea(value, label, extra = {}) {
        const control = element('textarea');
        control.value = value ?? '';
        control.setAttribute('aria-label', label);
        for (const [name, attr] of Object.entries(extra)) control.setAttribute(name, attr);
        return control;
    }

    // 一栏：名字在上，控件在下，底下跟一句提示。
    function field(labelText, control, hint = '') {
        const wrap = element('label', '', 'jh-field');
        wrap.append(element('span', labelText, 'jh-field-label'), control);
        if (hint) wrap.append(element('span', hint, 'jh-field-hint'));
        return wrap;
    }

    // 一小节：一条细线隔开，顶上一行小标题。面板的标题是一级，这里的接二级，层级不跳。className 留给跟着这一节变的记号。
    function group(title, className = '') {
        const box = element('section', '', 'jh-shop-group ' + className);
        box.append(element('h2', title, 'jh-section-title'));
        return box;
    }

    // 一句一句的清单。
    function list(items, className = '') {
        const box = element('ul', '', 'jh-report-list' + (className ? ' ' + className : ''));
        for (const line of items) box.append(element('li', line));
        return box;
    }

    // 一颗按钮，记下焦点记号：重画之后焦点还落得到它上面。
    function marked(text, action, className, key) {
        const control = button(text, action, className);
        control.dataset.key = key;
        return control;
    }

    // 只有一个记号的按钮（叉、加号）：读屏软件听到的是 label。
    function glyph(text, label, action, className = 'stt-icon') {
        const control = button(text, action, className);
        control.setAttribute('aria-label', label);
        control.title = label;
        return control;
    }

    // 两步的删除：头一下点成「真的删掉？」，四秒内再点才删；过了一会儿自己变回去。
    function armed(text, action, key, confirmText = '真的删掉？') {
        const control = marked(text, () => {
            if (control.dataset.armed) return action();
            control.dataset.armed = 'true';
            control.textContent = confirmText;
            control.classList.add('is-danger');
            setTimeout(() => {
                delete control.dataset.armed;
                control.textContent = text;
                control.classList.remove('is-danger');
            }, 4000);
        }, 'jh-action', key);
        return control;
    }

    // 重画一块时保住键盘焦点：焦点在这一块里的哪一颗按钮上，重画之后还落到它上面；没有了就落到这一块的头一颗。
    function keepFocus(container, redraw) {
        const key = container.contains(document.activeElement) ? document.activeElement.dataset.key : '';
        redraw();
        if (!key) return;
        const again = container.querySelector(`[data-key="${CSS.escape(key)}"]`);
        (again ?? container.querySelector('[data-key]') ?? container).focus?.({ preventScroll: true });
    }

    // 一枚小牌子。
    function tag(text, className = '') {
        return element('span', text, 'jh-tag ' + className);
    }

    return { element, button, input, textarea, field, group, list, marked, glyph, armed, keepFocus, tag };
}
